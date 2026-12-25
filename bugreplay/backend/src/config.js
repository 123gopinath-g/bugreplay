const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const production = process.env.NODE_ENV === 'production';
if (production && (!process.env.MONGODB_URI || !process.env.CORS_ORIGINS ||
    !process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32 ||
    /change|example|bugreplay|replace/i.test(process.env.JWT_SECRET))) {
  throw new Error('Production requires MongoDB, explicit CORS_ORIGINS and a random JWT_SECRET of 32+ characters.');
}
module.exports = {
  production,
  port: Number(process.env.PORT) || 4000,
  nodeEnv: process.env.NODE_ENV || 'development',
  jwtSecret: process.env.JWT_SECRET || require('node:crypto').randomBytes(32).toString('hex'),
  mongodbUri: process.env.MONGODB_URI || '',
  geminiApiKey: process.env.GEMINI_API_KEY || '',
  geminiModel: process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite',
  githubToken: process.env.GITHUB_TOKEN || '',
  githubDefaultRepo: process.env.GITHUB_DEFAULT_REPO || '',
  corsOrigins: (process.env.CORS_ORIGINS || 'http://localhost:4000,http://127.0.0.1:4000,http://localhost:5173,http://127.0.0.1:5173,http://localhost:5500,http://127.0.0.1:5500')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
  localDbPath: path.join(__dirname, '..', 'data', 'bugreplay-db.json'),
};
