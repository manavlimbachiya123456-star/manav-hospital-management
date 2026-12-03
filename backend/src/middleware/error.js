const multer = require('multer');
const { AppError } = require('../utils/helpers');

const notFound = (req, res, next) => next(new AppError(404, 'That page or record could not be found.', 'NOT_FOUND'));

// Never leak internals: unknown errors become a friendly generic message.
// eslint-disable-next-line no-unused-vars
function errorHandler(err, req, res, next) {
  if (err instanceof AppError) {
    return res.status(err.status).json({ message: err.message, code: err.code, ...(err.extra || {}) });
  }
  if (err instanceof multer.MulterError) {
    const msg = err.code === 'LIMIT_FILE_SIZE' ? 'That file is too large. Maximum size is 15 MB.' : 'The file could not be uploaded. Please try again.';
    return res.status(400).json({ message: msg, code: 'UPLOAD_FAILED' });
  }
  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({ message: 'The request could not be read. Please try again.', code: 'BAD_JSON' });
  }
  console.error('[error]', err);
  return res.status(500).json({ message: 'Something went wrong on our side. Please try again.', code: 'SERVER_ERROR' });
}

module.exports = { notFound, errorHandler };
