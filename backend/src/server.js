process.env.TZ = process.env.TZ || 'Asia/Kolkata';

const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const env = require('./config/env');
const { connect } = require('./config/db');
const routes = require('./routes');
const { notFound, errorHandler } = require('./middleware/error');

const app = express();
app.disable('x-powered-by');
app.use(helmet({ crossOriginResourcePolicy: { policy: 'same-site' } }));
app.use(cors({ origin: env.corsOrigin, credentials: false }));
app.use(express.json({ limit: '1mb' }));
app.use('/api', routes);
app.use(notFound);
app.use(errorHandler);

async function main() {
  try {
    await connect();
  } catch (e) {
    console.error('Could not connect to MongoDB:', e.message);
    console.error(`Check MONGODB_URI in backend/.env (currently ${env.mongoUri}).`);
    process.exit(1);
  }
  app.listen(env.port, () => console.log(`Manav Hospital API running on http://localhost:${env.port}`));
}

if (require.main === module) main();

module.exports = { app, main };
