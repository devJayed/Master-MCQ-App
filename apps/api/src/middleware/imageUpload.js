const multer = require('multer');

const MAX_IMAGE_BYTES = 3 * 1024 * 1024;
const mimeTypes = ['image/jpeg', 'image/png', 'image/webp'];
const createImageUpload = (fieldName, label = 'Image') => {
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: MAX_IMAGE_BYTES, files: 1, fields: 0, parts: 2 },
    fileFilter(req, file, callback) {
      callback(null, mimeTypes.includes(file.mimetype));
    },
  }).single(fieldName);
  return (req, res, next) => {
    upload(req, res, (error) => {
      if (error)
        return res.status(error.code === 'LIMIT_FILE_SIZE' ? 413 : 400).json({
          message:
            error.code === 'LIMIT_FILE_SIZE'
              ? `${label} must be 3 MB or smaller.`
              : `Upload exactly one image using the ${fieldName} field, without additional fields.`,
        });
      if (!req.file || !isValidImage(req.file))
        return res.status(400).json({ message: 'Choose a valid JPEG, PNG, or WebP image.' });
      next();
    });
  };
};

function isValidImage(file) {
  const data = file.buffer;
  if (file.mimetype === 'image/jpeg') {
    return data.length >= 3 && data.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]));
  }
  if (file.mimetype === 'image/png') {
    return data.length >= 8 && data.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'));
  }
  return (
    file.mimetype === 'image/webp' &&
    data.length >= 12 &&
    data.toString('ascii', 0, 4) === 'RIFF' &&
    data.toString('ascii', 8, 12) === 'WEBP'
  );
}

module.exports = { createImageUpload, MAX_IMAGE_BYTES, isValidImage };
