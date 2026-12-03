const jwt = require('jsonwebtoken');
const env = require('../config/env');
const { User, Doctor } = require('../models');
const { AppError } = require('../utils/helpers');

// Verifies the JWT and re-checks the user in the database on every request,
// so deactivated accounts lose access immediately. Authorization is enforced here,
// never only in the frontend.
async function authenticate(req, res, next) {
  try {
    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : null;
    if (!token) throw new AppError(401, 'Please sign in to continue.', 'NO_TOKEN');
    let payload;
    try {
      payload = jwt.verify(token, env.jwtSecret);
    } catch (e) {
      const msg = e.name === 'TokenExpiredError' ? 'Your session has expired. Please sign in again.' : 'Please sign in to continue.';
      throw new AppError(401, msg, 'BAD_TOKEN');
    }
    const user = await User.findById(payload.sub);
    if (!user || !user.active) throw new AppError(401, 'Please sign in to continue.', 'BAD_TOKEN');
    const doc = user.role === 'doctor' ? await Doctor.findOne({ user: user._id }) : null;
    req.user = { id: user.id, name: user.full_name, role: user.role, doctorId: doc ? doc.id : null };
    next();
  } catch (e) {
    next(e);
  }
}

const requireRole = (...roles) => (req, res, next) => (
  roles.includes(req.user.role)
    ? next()
    : next(new AppError(403, 'You do not have permission to do this.', 'FORBIDDEN'))
);

module.exports = { authenticate, requireRole };
