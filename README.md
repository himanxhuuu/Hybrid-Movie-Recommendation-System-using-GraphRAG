# Hybrid Movie Recommendation System using GraphRAG

AI-powered hybrid movie recommendation system built with GraphRAG architecture using Neo4j, Pinecone, Gemini LLM, LangChain, Node.js, and Express.

The system combines graph-based reasoning with semantic vector search to answer natural language movie queries, resolve entities, classify intent, and recommend context-aware movies.

## Features

- Natural language movie recommendation queries
- GraphRAG pipeline with Neo4j and Pinecone
- Entity resolution for movies, actors, directors, genres, themes, and awards
- Query classification into graph-based or similarity-based search
- Neo4j graph traversal for structured movie knowledge
- Pinecone vector search for semantic recommendations
- Gemini LLM for reasoning, classification, and response generation
- Express.js REST API backend
- Responsive frontend UI
- Docker and Render deployment configuration

## Tech Stack

- Node.js
- Express.js
- Neo4j
- Pinecone
- Gemini API
- LangChain
- HTML, CSS, JavaScript
- Docker

## Project Structure

```text
.
├── server.js
├── 1_testConnection.js
├── 2_config.js
├── 3_pdfParser.js
├── 4_entityExtractor.js
├── 5_graphBuilder.js
├── 6_vectorStore.js
├── 7_runIndexing.js
├── 8_cypherTemplates.js
├── 9_entityResolver.js
├── 10_queryClassifier.js
├── 11_graphHandler.js
├── 12_similarityHandler.js
├── 13_runQuery.js
├── public/
│   ├── index.html
│   ├── styles.css
│   └── app.js
├── Dockerfile
├── render.yaml
├── package.json
└── .env.example
