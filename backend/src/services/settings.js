const { Setting } = require('../models');

const DEFAULTS = {
  hospital_name: 'Manav Hospital',
  hospital_address: 'Hospital Address, City, Gujarat',
  hospital_phone: '+91 00000 00000',
  hospital_email: 'info@manavhospital.example',
  consultation_fee_new: '500',
  consultation_fee_old: '300',
  consultation_fee_emergency: '1000',
};

async function getAll() {
  const out = { ...DEFAULTS };
  for (const r of await Setting.find()) out[r.key] = r.value;
  return out;
}

async function set(key, value) {
  if (!(key in DEFAULTS)) return;
  await Setting.updateOne({ key }, { value: String(value) }, { upsert: true });
}

module.exports = { getAll, set, DEFAULTS };