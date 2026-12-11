
const { GoogleGenerativeAI } = require('@google/generative-ai');
const { Pinecone } = require('@pinecone-database/pinecone');

// Configuration
const EMBEDDING_MODEL = 'gemini-embedding-001';
const EMBEDDING_DIMENSIONS = 768;
const GENERATION_MODEL = process.env.GEMINI_MODEL || 'gemini-2.0-flash';

const EMBEDDING_VERSION = 'gemini-embedding-001-v1';

// Gemini client
function ai() {
  if (!process.env.GEMINI_API_KEY) {
    throw Object.assign(
      new Error('AI is not configured. Add GEMINI_API_KEY to .env.'),
      { status: 503 }
    );
  }

  return new GoogleGenerativeAI(process.env.GEMINI_API_KEY);
}

// Pinecone client
function pinecone() {
  if (!process.env.PINECONE_API_KEY || !process.env.PINECONE_INDEX) {
    throw Object.assign(
      new Error('Add Pinecone credentials to use document-grounded AI.'),
      { status: 503 }
    );
  }

  const pc = new Pinecone({
    apiKey: process.env.PINECONE_API_KEY
  });

  return pc.index(process.env.PINECONE_INDEX);
}

// Generate embeddings
async function embed(text, taskType = 'RETRIEVAL_DOCUMENT') {
  try {
    const model = ai().getGenerativeModel({
      model: EMBEDDING_MODEL
    });

    const result = await model.embedContent({
      content: {
        role: 'user',
        parts: [{ text }]
      },
      taskType,
      outputDimensionality: EMBEDDING_DIMENSIONS
    });

    const values = result.embedding.values;

    if (!values || values.length !== EMBEDDING_DIMENSIONS) {
      throw new Error(
        `Unexpected embedding size. Expected ${EMBEDDING_DIMENSIONS}.`
      );
    }

    return values;

  } catch (error) {
    console.error('Gemini embedding error:', error.message);
    throw error;
  }
}

// Split study material into chunks
function splitText(text, chunkSize = 900) {
  const chunks = [];

  for (let i = 0; i < text.length; i += chunkSize) {
    const chunk = text.slice(i, i + chunkSize).trim();

    if (chunk) {
      chunks.push(chunk);
    }
  }

  return chunks;
}

// Index uploaded study material
async function indexText(userId, docId, text) {
  const index = pinecone();

  const chunks = splitText(text);

  if (!chunks.length) {
    throw new Error('No readable text found in the study material.');
  }

  const vectors = [];

  console.log(`Indexing ${chunks.length} study material chunks...`);

  for (let i = 0; i < Math.min(chunks.length, 100); i++) {
    const embedding = await embed(
      chunks[i],
      'RETRIEVAL_DOCUMENT'
    );

    vectors.push({
      id: `${userId}-${docId}-${i}-${EMBEDDING_VERSION}`,
      values: embedding,
      metadata: {
        userId: String(userId),
        docId: String(docId),
        text: chunks[i],
        embeddingVersion: EMBEDDING_VERSION
      }
    });
  }

  await index.upsert(vectors);

  console.log('Study material indexed successfully.');

  return {
    chunksIndexed: vectors.length
  };
}

// Retrieve relevant study material and answer questions
async function ask(userId, question) {
  const index = pinecone();

  // Convert the question into an embedding
  const questionVector = await embed(
    question,
    'RETRIEVAL_QUERY'
  );

  // Search only the current user's vectors from this model version
  const matches = await index.query({
    vector: questionVector,
    topK: 5,
    includeMetadata: true,
    filter: {
      userId: { $eq: String(userId) },
      embeddingVersion: { $eq: EMBEDDING_VERSION }
    }
  });

  const context = (matches.matches || [])
    .map(item => item.metadata?.text)
    .filter(Boolean);

  if (!context.length) {
    return 'I could not find this in your uploaded study material. Please upload the relevant PDF first.';
  }

  // Generate an answer using retrieved material
  const model = ai().getGenerativeModel({
    model: GENERATION_MODEL
  });

  const prompt = `
You are Lumio, a helpful AI study assistant.

Answer the student's question using ONLY the study material provided below.

Instructions:
1. Explain concepts clearly and simply.
2. Organize long answers using headings and bullet points.
3. Do not invent information that is absent from the material.
4. If the answer is not present in the material, clearly say so.
5. Use examples only when they are supported by the material.

STUDY MATERIAL:
${context.join('\n\n---\n\n')}

STUDENT QUESTION:
${question}

ANSWER:
`;

  const result = await model.generateContent(prompt);

  return result.response.text();
}

// Generate quiz questions
async function generateQuiz(userId, topic) {
  const context = await ask(
    userId,
    `Summarize the important concepts related to ${topic}.`
  );

  if (context.startsWith('I could not find this')) {
    throw Object.assign(
      new Error('Upload relevant study material before generating a quiz.'),
      { status: 400 }
    );
  }

  const model = ai().getGenerativeModel({
    model: GENERATION_MODEL
  });

  const prompt = `
Create exactly five multiple-choice questions using ONLY the study material below.

Topic: ${topic}

Study material:
${context}

Return ONLY a valid JSON array.
Do not include Markdown code fences or extra explanations.

Each question must follow this format:
{
  "prompt": "Question text",
  "options": [
    "Option A",
    "Option B",
    "Option C",
    "Option D"
  ],
  "correctAnswer": 0,
  "explanation": "Short explanation"
}

The correctAnswer must be a zero-based integer from 0 to 3.
`;

  const result = await model.generateContent(prompt);

  const raw = result.response.text()
    .replace(/```json/gi, '')
    .replace(/```/g, '')
    .trim();

  // Safely extract the JSON array
  const start = raw.indexOf('[');
  const end = raw.lastIndexOf(']');

  if (start === -1 || end === -1) {
    throw new Error('AI returned an invalid quiz format. Please try again.');
  }

  const questions = JSON.parse(raw.slice(start, end + 1));

  if (!Array.isArray(questions) || !questions.length) {
    throw new Error('AI could not generate quiz questions.');
  }

  return questions;
}

module.exports = {
  indexText,
  ask,
  generateQuiz
};
