# Architecture and API flow
```mermaid
flowchart TD
 UI[React + Vite] -->|JWT REST| API[Express API]
 API --> DB[(MongoDB)]
 API --> CACHE[(Redis / rate-limit cache)]
 API --> GEM[Gemini LLM + embeddings]
 GEM <--> VEC[(Pinecone vector index)]
```
1. Register/login: bcrypt verifies passwords; API returns a signed JWT.
2. Private endpoints validate JWT and scope records to the authenticated user.
3. Notes and quizzes use MongoDB CRUD.
4. PDF upload extracts text, chunks it, creates embeddings and upserts vectors with user metadata.
5. AI Q&A embeds the question, retrieves only that user's matching chunks and grounds the Gemini prompt in them.
