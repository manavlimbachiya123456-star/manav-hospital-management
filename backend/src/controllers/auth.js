const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const env = require('../config/env');
const { User, Doctor } = require('../models');
const { AppError, wrap, str } = require('../utils/helpers');
const { audit } = require('../services/audit');
const settings = require('../services/settings');

exports.login = wrap(async (req, res) => {
  const { username, password, role } = req.body || {};
  if (!str(username) || !password || !role) {
    throw new AppError(400, 'Please enter your username or mobile, password and role.', 'MISSING_FIELDS');
  }
  const id = str(username).toLowerCase();
  const user = await User.findOne({ active: true, $or: [{ username: id }, { mobile: id }] });
  const ok = user && user.role === role && await bcrypt.compare(String(password), user.password_hash);
  if (!ok) {
    await audit(null, 'Failed sign-in attempt', id);
    throw new AppError(401, 'Incorrect username, password or role.', 'BAD_LOGIN');
  }
  const doc = user.role === 'doctor' ? await Doctor.findOne({ user: user._id }) : null;
  const token = jwt.sign({ sub: user.id, role: user.role }, env.jwtSecret, { expiresIn: env.jwtExpires });
  const u = { id: user.id, name: user.full_name, role: user.role, doctorId: doc ? doc.id : null };
  await audit(u, 'Signed in', user.username);
  res.json({ token, user: u, hospital: (await settings.getAll()).hospital_name });
});

exports.me = wrap(async (req, res) => {
  res.json({ user: req.user, settings: await settings.getAll() });
});

exports.changePassword = wrap(async (req, res) => {
  const { current_password: cur, new_password: next } = req.body || {};
  if (!cur || !next || String(next).length < 8) {
    throw new AppError(400, 'Please enter your current password and a new password of at least 8 characters.', 'WEAK_PASSWORD');
  }
  const user = await User.findById(req.user.id);
  if (!(await bcrypt.compare(String(cur), user.password_hash))) {
    throw new AppError(400, 'Your current password is not correct.', 'BAD_PASSWORD');
  }
  user.password_hash = await bcrypt.hash(String(next), 10);
  await user.save();
  await audit(req.user, 'Changed own password', user.username);
  res.json({ ok: true });
});
