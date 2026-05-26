import dotenv from "dotenv";
import express from "express";
import path from "path";
import { fileURLToPath } from "url";
import { resolveQueryEntities } from "./9_entityResolver.js";
import { classifyQuery } from "./10_queryClassifier.js";
import { handleGraphQuery } from "./11_graphHandler.js";
import { handleSimilarityQuery } from "./12_similarityHandler.js";
import { closeConnections, driver, pineconeIndex, embedText, llm } from "./2_config.js";

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = Number(process.env.PORT || 3000);
const NODE_ENV = process.env.NODE_ENV || "development";
const MAX_QUERY_LENGTH = 500;
const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX = Number(process.env.RATE_LIMIT_MAX || 40);
const rateLimitStore = new Map();

app.disable("x-powered-by");
app.use(express.json({ limit: "128kb" }));
app.use(express.static(path.join(__dirname, "public")));

app.use((req, res, next) => {
  const origin = process.env.CORS_ORIGIN || "*";
  res.setHeader("Access-Control-Allow-Origin", origin);
  res.setHeader("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
  res.setHeader("Cross-Origin-Opener-Policy", "same-origin");
  res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "no-referrer");
  if (req.method === "OPTIONS") return res.sendStatus(204);
  next();
});

app.use((req, res, next) => {
  const now = Date.now();
  const ip = req.ip || req.socket.remoteAddress || "unknown";
  const bucket = rateLimitStore.get(ip) || { count: 0, resetAt: now + RATE_LIMIT_WINDOW_MS };

  if (bucket.resetAt <= now) {
    bucket.count = 0;
    bucket.resetAt = now + RATE_LIMIT_WINDOW_MS;
  }

  bucket.count += 1;
  rateLimitStore.set(ip, bucket);
  res.setHeader("X-RateLimit-Limit", String(RATE_LIMIT_MAX));
  res.setHeader("X-RateLimit-Remaining", String(Math.max(0, RATE_LIMIT_MAX - bucket.count)));

  if (bucket.count > RATE_LIMIT_MAX) {
    return res.status(429).json({
      error: "Too many requests. Please wait a minute and try again.",
    });
  }

  next();
});

setInterval(() => {
  const now = Date.now();
  for (const [ip, bucket] of rateLimitStore.entries()) {
    if (bucket.resetAt <= now) rateLimitStore.delete(ip);
  }
}, RATE_LIMIT_WINDOW_MS).unref();

function validateQuery(value) {
  if (typeof value !== "string") {
    return "query must be a string";
  }

  const query = value.trim();
  if (!query) {
    return "query is required";
  }

  if (query.length > MAX_QUERY_LENGTH) {
    return `query must be ${MAX_QUERY_LENGTH} characters or fewer`;
  }

  return null;
}

function toPublicError(error) {
  if (isQuotaError(error)) {
    return "Gemini quota exceeded. Please wait for your quota to reset, enable billing, or switch to another Gemini API key/model.";
  }

  if (NODE_ENV === "production") {
    return "Something went wrong while processing your request.";
  }

  return error?.message || "Unexpected server error";
}

function isQuotaError(error) {
  const message = String(error?.message || error || "");
  return message.includes("429")
    || message.toLowerCase().includes("too many requests")
    || message.toLowerCase().includes("quota exceeded");
}

async function runMovieQuery(query) {
  const startedAt = Date.now();
  const resolved = await resolveQueryEntities(query);
  const classification = await classifyQuery(query, resolved);
  const answer = classification.type === "similarity"
    ? await handleSimilarityQuery(query, resolved)
    : await handleGraphQuery(query, resolved);

  return {
    query,
    answer,
    classification,
    resolved,
    durationMs: Date.now() - startedAt,
  };
}

app.get("/api/health", async (req, res) => {
  const deep = req.query.deep === "1";
  const services = {
    api: "ok",
    neo4j: "unknown",
    pinecone: "unknown",
    gemini: deep ? "unknown" : "skipped",
    embeddings: deep ? "unknown" : "skipped",
  };

  let session;
  try {
    session = driver.session({ defaultAccessMode: "READ" });
    await session.run("RETURN 1 AS ok");
    services.neo4j = "ok";
  } catch (error) {
    services.neo4j = error.message;
  } finally {
    if (session) await session.close();
  }

  try {
    await pineconeIndex.describeIndexStats();
    services.pinecone = "ok";
  } catch (error) {
    services.pinecone = error.message;
  }

  if (deep) {
    try {
      const response = await llm.invoke("Reply with ok.");
      services.gemini = response.content ? "ok" : "empty response";
    } catch (error) {
      services.gemini = isQuotaError(error) ? "quota exceeded" : error.message;
    }

    try {
      const vector = await embedText("health check");
      services.embeddings = vector.length === 3072 ? "ok" : `unexpected dimension ${vector.length}`;
    } catch (error) {
      services.embeddings = isQuotaError(error) ? "quota exceeded" : error.message;
    }
  }

  const healthy = Object.values(services).every((value) => value === "ok" || value === "skipped");
  res.status(healthy ? 200 : 503).json({
    status: healthy ? "ok" : "degraded",
    services,
    timestamp: new Date().toISOString(),
  });
});

app.post("/api/query", async (req, res, next) => {
  const validationError = validateQuery(req.body?.query);

  if (validationError) {
    return res.status(400).json({ error: validationError });
  }

  const query = req.body.query.trim();

  try {
    const result = await runMovieQuery(query);
    res.json(result);
  } catch (error) {
    next(error);
  }
});

app.post("/api/resolve", async (req, res, next) => {
  const validationError = validateQuery(req.body?.query);

  if (validationError) {
    return res.status(400).json({ error: validationError });
  }

  const query = req.body.query.trim();

  try {
    res.json(await resolveQueryEntities(query));
  } catch (error) {
    next(error);
  }
});

app.post("/api/classify", async (req, res, next) => {
  const validationError = validateQuery(req.body?.query);

  if (validationError) {
    return res.status(400).json({ error: validationError });
  }

  const query = req.body.query.trim();

  try {
    const resolved = req.body?.resolved || await resolveQueryEntities(query);
    const classification = await classifyQuery(query, resolved);
    res.json({ query, resolved, classification });
  } catch (error) {
    next(error);
  }
});

app.use((req, res, next) => {
  if (req.path.startsWith("/api/")) {
    return res.status(404).json({ error: "API route not found" });
  }

  if (req.method !== "GET") {
    return next();
  }

  res.sendFile(path.join(__dirname, "public", "index.html"));
});

app.use((error, _req, res, _next) => {
  console.error("API error:", error);
  res.status(isQuotaError(error) ? 429 : 500).json({ error: toPublicError(error) });
});

const server = app.listen(PORT, () => {
  console.log(`Movie GraphRAG API running on http://localhost:${PORT}`);
});

async function shutdown(signal) {
  console.log(`\n${signal} received. Closing server...`);
  server.close(async () => {
    try {
      await closeConnections();
      process.exit(0);
    } catch (error) {
      console.error("Shutdown failed:", error);
      process.exit(1);
    }
  });
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
