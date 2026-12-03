const crypto = require('crypto');
const fs = require('fs');
const multer = require('multer');
const path = require('path');
const env = require('../config/env');
const { AppError } = require('../utils/helpers');

const EXT = { 'application/pdf': '.pdf', 'image/jpeg': '.jpg', 'image/png': '.png' };

const upload = multer({
  storage: multer.diskStorage({
    destination: env.uploadDir,
    // Random on-disk name: the original name and path are never exposed.
    filename: (req, file, cb) => cb(null, crypto.randomBytes(16).toString('hex') + (EXT[file.mimetype] || '')),
  }),
  limits: { fileSize: 15 * 1024 * 1024, files: 1 },
  fileFilter: (req, file, cb) => (
    EXT[file.mimetype] ? cb(null, true) : cb(new AppError(400, 'Only PDF, JPG or PNG files can be uploaded.', 'BAD_FILE_TYPE'))
  ),
});

// Checks the real file signature, not just the declared type.
function hasValidSignature(filePath, mime) {
  const fd = fs.openSync(filePath, 'r');
  const buf = Buffer.alloc(8);
  fs.readSync(fd, buf, 0, 8, 0);
  fs.closeSync(fd);
  if (mime === 'application/pdf') return buf.slice(0, 4).toString() === '%PDF';
  if (mime === 'image/png') return buf.slice(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47]));
  if (mime === 'image/jpeg') return buf.slice(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]));
  return false;
}

const reportFilePath = (storedName) => path.join(env.uploadDir, path.basename(storedName));

module.exports = { upload, hasValidSignature, reportFilePath };
