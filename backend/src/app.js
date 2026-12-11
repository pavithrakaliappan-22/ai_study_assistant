
require('dotenv').config();

const express = require('express');
const cors = require('cors');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { body, validationResult } = require('express-validator');
const multer = require('multer');
const pdf = require('pdf-parse');
const rateLimit = require('express-rate-limit');
const Redis = require('ioredis');
const { RedisStore } = require('rate-limit-redis');

const { User, Note, Quiz, Attempt } = require('./models');
const AI = require('./ai');

const app = express();

// Middleware
app.use(cors({
  origin: (process.env.CLIENT_URL || 'http://localhost:5173').split(',')
}));

app.use(express.json({ limit: '1mb' }));

// Redis rate limiting
let redisClient = null;

if (process.env.REDIS_URL) {
  redisClient = new Redis(process.env.REDIS_URL, {
    lazyConnect: true,
    maxRetriesPerRequest: 1
  });

  redisClient.connect().catch(() => {
    console.warn('Redis unavailable; using in-memory rate limiting');
    redisClient = null;
  });
}

const limiterOptions = {
  windowMs: 900000,
  limit: 120,
  standardHeaders: true,
  legacyHeaders: false
};

if (redisClient) {
  limiterOptions.store = new RedisStore({
    sendCommand: (...args) => redisClient.call(...args)
  });
}

app.use('/api', rateLimit(limiterOptions));

// Authentication middleware
const auth = (req, res, next) => {
  try {
    const token = (req.headers.authorization || '')
      .replace(/^Bearer\s+/i, '');

    if (!token) throw Error();

    req.user = jwt.verify(token, process.env.JWT_SECRET);
    next();
  } catch {
    return res.status(401).json({
      message: 'Please sign in again.'
    });
  }
};

// Error response
const fail = (res, error) => {
  console.error('API ERROR:', error.stack || error);

  res.status(error.status || 500).json({
    message: error.message || 'Server error'
  });
};

// Health check
app.get('/api/health', (req, res) => {
  res.json({
    status: 'ok',
    service: 'Lumio API'
  });
});

// Register
app.post(
  '/api/auth/register',
  [
    body('name').trim().notEmpty(),
    body('email').isEmail().normalizeEmail(),
    body('password').isLength({ min: 8 })
  ],
  async (req, res) => {
    try {
      if (!validationResult(req).isEmpty()) {
        return res.status(400).json({
          message: 'Enter a name, valid email and password (8+ characters).'
        });
      }

      const { name, email, password } = req.body;

      if (await User.findOne({ email })) {
        return res.status(409).json({
          message: 'Email already registered.'
        });
      }

      const user = await User.create({
        name,
        email,
        password: await bcrypt.hash(password, 12)
      });

      res.status(201).json({
        token: jwt.sign(
          { id: user.id },
          process.env.JWT_SECRET,
          { expiresIn: '7d' }
        ),
        user: {
          id: user.id,
          name,
          email
        }
      });

    } catch (error) {
      fail(res, error);
    }
  }
);

// Login
app.post('/api/auth/login', async (req, res) => {
  try {
    const user = await User.findOne({
      email: String(req.body.email || '').toLowerCase()
    });

    if (
      !user ||
      !await bcrypt.compare(req.body.password || '', user.password)
    ) {
      return res.status(401).json({
        message: 'Incorrect email or password.'
      });
    }

    res.json({
      token: jwt.sign(
        { id: user.id },
        process.env.JWT_SECRET,
        { expiresIn: '7d' }
      ),
      user: {
        id: user.id,
        name: user.name,
        email: user.email
      }
    });

  } catch (error) {
    fail(res, error);
  }
});

// Get notes
app.get('/api/notes', auth, async (req, res) => {
  try {
    const notes = await Note.find({
      user: req.user.id
    }).sort({ updatedAt: -1 });

    res.json(notes);
  } catch (error) {
    fail(res, error);
  }
});

// Create note
app.post(
  '/api/notes',
  auth,
  [
    body('title').trim().notEmpty().isLength({ max: 120 }),
    body('content').trim().notEmpty()
  ],
  async (req, res) => {
    if (!validationResult(req).isEmpty()) {
      return res.status(400).json({
        message: 'Title and content are required.'
      });
    }

    try {
      const note = await Note.create({
        ...req.body,
        user: req.user.id
      });

      res.status(201).json(note);

    } catch (error) {
      fail(res, error);
    }
  }
);

// Update note
app.put('/api/notes/:id', auth, async (req, res) => {
  try {
    const note = await Note.findOneAndUpdate(
      {
        _id: req.params.id,
        user: req.user.id
      },
      {
        $set: {
          title: req.body.title,
          subject: req.body.subject,
          content: req.body.content
        }
      },
      {
        new: true,
        runValidators: true
      }
    );

    if (!note) {
      return res.status(404).json({
        message: 'Note not found.'
      });
    }

    res.json(note);

  } catch (error) {
    fail(res, error);
  }
});

// Delete note
app.delete('/api/notes/:id', auth, async (req, res) => {
  try {
    const note = await Note.findOneAndDelete({
      _id: req.params.id,
      user: req.user.id
    });

    if (!note) {
      return res.status(404).json({
        message: 'Note not found.'
      });
    }

    res.json({ message: 'Deleted' });

  } catch (error) {
    fail(res, error);
  }
});

// Get quizzes
app.get('/api/quizzes', auth, async (req, res) => {
  try {
    res.json(await Quiz.find({ user: req.user.id }));
  } catch (error) {
    fail(res, error);
  }
});

// Create quiz
app.post('/api/quizzes', auth, async (req, res) => {
  try {
    if (
      !req.body.title ||
      !Array.isArray(req.body.questions) ||
      !req.body.questions.length
    ) {
      return res.status(400).json({
        message: 'Quiz title and questions are required.'
      });
    }

    const quiz = await Quiz.create({
      ...req.body,
      user: req.user.id
    });

    res.status(201).json(quiz);

  } catch (error) {
    fail(res, error);
  }
});

// Submit quiz attempt
app.post('/api/quizzes/:id/attempt', auth, async (req, res) => {
  try {
    const quiz = await Quiz.findOne({
      _id: req.params.id,
      user: req.user.id
    });

    if (!quiz) {
      return res.status(404).json({
        message: 'Quiz not found.'
      });
    }

    const answers = Array.isArray(req.body.answers)
      ? req.body.answers
      : [];

    const score = quiz.questions.reduce(
      (total, question, index) =>
        total + (answers[index] === question.correctAnswer ? 1 : 0),
      0
    );

    const attempt = await Attempt.create({
      user: req.user.id,
      quiz: quiz.id,
      answers,
      score,
      total: quiz.questions.length
    });

    res.json({
      score,
      total: quiz.questions.length,
      attemptId: attempt.id
    });

  } catch (error) {
    fail(res, error);
  }
});

// Quiz history
app.get('/api/quizzes/history', auth, async (req, res) => {
  try {
    const history = await Attempt.find({
      user: req.user.id
    })
      .sort({ createdAt: -1 })
      .populate('quiz', 'title subject')
      .limit(50);

    res.json(history);

  } catch (error) {
    fail(res, error);
  }
});

// PDF upload configuration
const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 8 * 1024 * 1024
  },
  fileFilter: (req, file, callback) => {
    if (file.mimetype !== 'application/pdf') {
      return callback(new Error('Only PDF files are supported.'));
    }

    callback(null, true);
  }
});

// PDF upload and AI indexing
app.post(
  '/api/ai/upload',
  auth,
  upload.single('file'),
  async (req, res) => {
    try {
      if (!req.file) {
        return res.status(400).json({
          message: 'Choose a PDF under 8 MB.'
        });
      }

      console.log('\n========== PDF UPLOAD STARTED ==========');
      console.log('File:', req.file.originalname);
      console.log('Size:', req.file.size, 'bytes');
      console.log('MIME type:', req.file.mimetype);

      // Extract PDF text
      console.log('Reading PDF...');

      const parsedPDF = await pdf(req.file.buffer);
      const extractedText = parsedPDF.text.trim();

      console.log(
        'Extracted characters:',
        extractedText.length
      );

      if (!extractedText) {
        return res.status(400).json({
          message: 'No selectable text found in this PDF.'
        });
      }

      // Save extracted material
      console.log('Saving study material...');

      const note = await Note.create({
        user: req.user.id,
        title: req.body.title || req.file.originalname,
        subject: 'Uploaded material',
        content: extractedText.slice(0, 100000)
      });

      // Create embeddings and index in Pinecone
      console.log('Creating AI embeddings and indexing...');

      await AI.indexText(
        req.user.id,
        note.id,
        extractedText
      );

      console.log('PDF uploaded and indexed successfully.');
      console.log('========== PDF UPLOAD COMPLETE ==========\n');

      res.status(201).json({
        message: 'PDF uploaded and indexed.',
        note
      });

    } catch (error) {
      console.error('\n========== PDF UPLOAD ERROR ==========');
      console.error('Error name:', error.name);
      console.error('Error message:', error.message);
      console.error('Full error:', error.stack || error);
      console.error('======================================\n');

      fail(res, error);
    }
  }
);

// Ask AI Tutor
app.post('/api/ai/ask', auth, async (req, res) => {
  try {
    if (!req.body.question?.trim()) {
      return res.status(400).json({
        message: 'Question is required.'
      });
    }

    const answer = await AI.ask(
      req.user.id,
      req.body.question
    );

    res.json({ answer });

  } catch (error) {
    fail(res, error);
  }
});

// Generate AI quiz
app.post('/api/ai/generate-quiz', auth, async (req, res) => {
  try {
    const questions = await AI.generateQuiz(
      req.user.id,
      req.body.topic || 'uploaded study notes'
    );

    res.json({
      title: 'AI Study Quiz',
      subject: req.body.subject || 'Study material',
      questions
    });

  } catch (error) {
    fail(res, error);
  }
});

// General error handler
app.use((error, req, res, next) => {
  console.error('Unhandled error:', error.stack || error);

  if (res.headersSent) {
    return next(error);
  }

  fail(res, error);
});

module.exports = app;
