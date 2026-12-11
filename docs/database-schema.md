# Database schema
- User: name, unique email, bcrypt password hash, timestamps.
- Note: owner User ref, title, subject, content, tags, timestamps.
- Quiz: owner User ref, title, subject, questions (prompt/options/correctAnswer/explanation).
- Attempt: owner User ref, Quiz ref, answers, score, total, timestamps.
