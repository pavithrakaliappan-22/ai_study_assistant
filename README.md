# Lumio — AI Study Assistant
A polished full-stack study workspace with notes, quizzes, progress tracking, PDF upload and grounded AI Q&A.

## Stack
React + Vite, Express, MongoDB/Mongoose, JWT + bcrypt, Gemini, Pinecone, Redis-compatible rate limiting, Jest + Supertest, Docker, GitHub Actions.

## Run locally
1. Install Node.js 20+ and Git.
2. Copy `backend/.env.example` to `backend/.env` and set `MONGODB_URI` and a long `JWT_SECRET`.
3. In terminal 1: `cd backend && npm install && npm run dev`
4. In terminal 2: `cd frontend && npm install && npm run dev`
5. Open the Vite URL (usually http://localhost:5173).

The UI includes a preview mode with sample notes. To save data, create an account and configure MongoDB.
AI features require Gemini and Pinecone credentials. Without them, core notes/quizzes still work and AI endpoints return a friendly setup error.

## Architecture
React SPA -> Express REST API -> MongoDB. Express authenticates JWTs and scopes every record by user. AI service embeds uploaded PDF text and questions with Gemini, stores chunks in Pinecone, retrieves the user's relevant chunks, then asks Gemini to answer only from that context. Redis is used as the shared rate-limit store when `REDIS_URL` is configured (via `rate-limit-redis`); without Redis, express-rate-limit falls back to in-memory storage for local development.

## Deployment
- Backend: Render, root directory `backend`, build `npm install`, start `npm start`. Add env vars from `.env.example`.
- Frontend: Vercel, root directory `frontend`, build `npm run build`, output `dist`, set `VITE_API_URL=https://YOUR-RENDER-URL/api`.
- Set backend `CLIENT_URL` to your Vercel URL. Configure MongoDB Atlas network access.
- For AI, create a Gemini API key and Pinecone index, then set `GEMINI_API_KEY`, `PINECONE_API_KEY`, `PINECONE_INDEX`.
- Never commit `.env` or secrets.

## Tests and Docker
`cd backend && npm test`
`cd backend && docker build -t lumio-api .`
