// Creates the first staff accounts, rooms, charge catalogue and default settings.
// Safe to re-run: existing records are left alone. No patient data is ever created.
process.env.TZ = process.env.TZ || 'Asia/Kolkata';
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const mongoose = require('mongoose');
const { connect } = require('../config/db');
const { User, Doctor, Room, Service } = require('../models');
const settings = require('../services/settings');

const randomPassword = () => crypto.randomBytes(9).toString('base64url');

async function ensureUser({ username, full_name, role }) {
  if (await User.exists({ username })) return null;
  const password = process.env.SEED_PASSWORD || randomPassword();
  const user = await User.create({ username, full_name, role, password_hash: await bcrypt.hash(password, 10) });
  console.log(`  created ${role.padEnd(9)} username: ${username.padEnd(12)} password: ${password}`);
  return user;
}

async function main() {
  await connect();
  console.log('Creating accounts (write these passwords down — they are shown only once):');
  await ensureUser({ username: 'admin', full_name: 'Hospital Admin', role: 'admin' });
  await ensureUser({ username: 'reception', full_name: 'Reception Counter', role: 'reception' });
  for (const [username, name, spec] of [['dr.patel', 'Dr. Patel', 'General Physician'], ['dr.shah', 'Dr. Shah', 'General Physician']]) {
    const u = await ensureUser({ username, full_name: name, role: 'doctor' });
    if (u) await Doctor.create({ user: u._id, specialization: spec });
  }

  if (!(await Room.countDocuments())) {
    const rooms = [];
    for (let i = 1; i <= 10; i += 1) {
      const ac = i % 2 === 1;
      rooms.push({ room_no: String(100 + i), room_type: ac ? 'Private' : 'General', ac: ac ? 'AC' : 'Non-AC', rate: ac ? 2500 : 1200 });
    }
    await Room.insertMany(rooms);
    console.log('  created 10 sample rooms (edit rates in Admin → Rooms)');
  }
  if (!(await Service.countDocuments())) {
    await Service.insertMany([
      { name: 'Doctor visit fee', category: 'doctor_fee', default_price: 800 },
      { name: 'Nursing / service charge', category: 'other', default_price: 300 },
      { name: 'Dressing / minor procedure', category: 'other', default_price: 500 },
      { name: 'Injection / IV fluids', category: 'other', default_price: 250 },
    ]);
    console.log('  created sample charge catalogue (editable by admin)');
  }
  for (const [k, v] of Object.entries(settings.DEFAULTS)) await settings.set(k, (await settings.getAll())[k] ?? v);
  console.log('Done. Update hospital address/phone/email and consultation charges in Admin → Settings.');
  await mongoose.disconnect();
}

main().catch((e) => { console.error(e); process.exit(1); });
