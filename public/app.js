const form = document.querySelector("#queryForm");
const input = document.querySelector("#queryInput");
const answer = document.querySelector("#answer");
const duration = document.querySelector("#duration");
const classification = document.querySelector("#classification");
const entities = document.querySelector("#entities");
const unresolved = document.querySelector("#unresolved");
const healthBadge = document.querySelector("#healthBadge");
const suggestions = document.querySelectorAll(".suggestions button");

function setLoading(isLoading) {
  const button = form.querySelector("button");
  button.disabled = isLoading;
  button.textContent = isLoading ? "Thinking" : "Ask";
}

function renderTrace(result) {
  classification.textContent = result.classification
    ? `${result.classification.type}: ${result.classification.reasoning}`
    : "Not available";

  const resolvedEntities = result.resolved?.entities || [];
  entities.textContent = resolvedEntities.length
    ? resolvedEntities.map((entity) => `${entity.nodeName} (${entity.label})`).join(", ")
    : "None";

  const unresolvedTerms = result.resolved?.unresolved || [];
  unresolved.textContent = unresolvedTerms.length ? unresolvedTerms.join(", ") : "None";
  duration.textContent = result.durationMs ? `${result.durationMs} ms` : "";
}

async function ask(query) {
  setLoading(true);
  answer.classList.remove("empty");
  answer.textContent = "Thinking through the graph...";
  duration.textContent = "";

  try {
    const response = await fetch("/api/query", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ query }),
    });

    const payload = await response.json();

    if (!response.ok) {
      throw new Error(payload.error || "Request failed");
    }

    answer.textContent = payload.answer;
    renderTrace(payload);
  } catch (error) {
    answer.textContent = error.message;
    classification.textContent = "Error";
    entities.textContent = "Not available";
    unresolved.textContent = "Not available";
  } finally {
    setLoading(false);
  }
}

async function checkHealth() {
  try {
    const response = await fetch("/api/health");
    const payload = await response.json();
    healthBadge.textContent = payload.status === "ok" ? "Online" : "Degraded";
    healthBadge.classList.toggle("ok", payload.status === "ok");
    healthBadge.classList.toggle("bad", payload.status !== "ok");
  } catch {
    healthBadge.textContent = "Offline";
    healthBadge.classList.add("bad");
  }
}

form.addEventListener("submit", (event) => {
  event.preventDefault();
  const query = input.value.trim();
  if (query) ask(query);
});

for (const button of suggestions) {
  button.addEventListener("click", () => {
    input.value = button.textContent;
    ask(button.textContent);
  });
}

checkHealth();
