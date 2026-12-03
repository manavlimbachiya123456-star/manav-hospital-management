const mongoose = require('mongoose');
const env = require('./env');

mongoose.set('strictQuery', true);

let transactionsSupported = false;

async function connect(uri = env.mongoUri) {
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 8000 });
  // Multi-document transactions need a replica set (MongoDB Atlas always is one).
  // A plain standalone mongod still works: we fall back to ordered writes without a session.
  try {
    const hello = await mongoose.connection.db.admin().command({ hello: 1 });
    transactionsSupported = !!hello.setName;
  } catch {
    transactionsSupported = false;
  }
  if (!transactionsSupported) {
    console.warn('[db] MongoDB is not a replica set: transactions disabled. Use Atlas or a replica set in production.');
  }
  await mongoose.syncIndexes();
  console.log('[db] connected to MongoDB');
}

// Runs fn(session) atomically when possible; fn must tolerate session === null.
async function withTransaction(fn) {
  if (!transactionsSupported) return fn(null);
  const session = await mongoose.startSession();
  try {
    let result;
    await session.withTransaction(async () => { result = await fn(session); });
    return result;
  } finally {
    session.endSession();
  }
}

module.exports = { mongoose, connect, withTransaction };
