const { AuditLog } = require('../models');

// Append-only. The model also blocks update/delete at the schema level.
async function audit(user, action, record = '') {
  try {
    await AuditLog.create({
      user: user?.id, user_name: user?.name ?? 'Anonymous', role: user?.role ?? '-', action, record: String(record),
    });
  } catch (e) {
    console.error('[audit] failed', e.message);
  }
}

module.exports = { audit };
