const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '../../.env') });

const root = path.join(__dirname, '../..');

if (!process.env.JWT_SECRET || process.env.JWT_SECRET === 'change-me') {
  throw new Error('JWT_SECRET is not set. Copy .env.example to .env and set a long random secret.');
}

module.exports = {
  port: Number(process.env.PORT) || 5000,
  jwtSecret: process.env.JWT_SECRET,
  jwtExpires: process.env.JWT_EXPIRES || '8h',
  mongoUri: process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/manav_hospital',
  aiUrl: process.env.AI_SERVICE_URL || 'http://localhost:8000',
  aiKey: process.env.AI_SERVICE_KEY || '',
  corsOrigin: (process.env.CORS_ORIGIN || 'http://localhost:5173').split(','),
  uploadDir: process.env.UPLOAD_DIR || path.join(root, 'uploads'),
};
