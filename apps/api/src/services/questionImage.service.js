const crypto = require('crypto');
const { v2: cloudinary } = require('cloudinary');
const { configureCloudinary, removeImage } = require('./cloudinaryImage.service');

async function uploadQuestionImage(buffer, { includeDimensions = false } = {}) {
  configureCloudinary();
  const publicId = `mcq-master/question-images/${crypto.randomUUID()}`;
  try {
    const result = await new Promise((resolve, reject) => {
      const stream = cloudinary.uploader.upload_stream(
        {
          public_id: publicId,
          resource_type: 'image',
          allowed_formats: ['jpg', 'png', 'webp'],
          overwrite: false,
          timeout: 30000,
          transformation: [{ width: 4096, height: 4096, crop: 'limit' }],
        },
        (error, uploaded) => (error ? reject(error) : resolve(uploaded))
      );
      stream.on('error', reject);
      stream.end(buffer);
    });
    if (result?.public_id !== publicId || !isQuestionImageUrl(result?.secure_url))
      throw new Error('Invalid upload result');
    const image = { url: result.secure_url, publicId };
    if (!includeDimensions) return image;
    const { width, height } = result;
    if (![width, height].every((value) => Number.isSafeInteger(value) && value > 0))
      throw new Error('Invalid image dimensions');
    return { ...image, width, height };
  } catch (error) {
    if (error?.http_code === 401) {
      throw Object.assign(
        new Error('Cloudinary rejected the API credentials. Ask an administrator to update them.'),
        { status: 503 }
      );
    }
    await removeImage(publicId);
    throw Object.assign(
      new Error('Could not upload the image. Please try another image or try again later.'),
      { status: 502 }
    );
  }
}

function isQuestionImageUrl(value) {
  const cloud = process.env.CLOUDINARY_CLOUD_NAME?.trim();
  if (!cloud || typeof value !== 'string' || value.length > 2048) return false;
  try {
    const url = new URL(value);
    const prefix = `/${cloud}/image/upload/`;
    if (
      url.protocol !== 'https:' ||
      url.hostname !== 'res.cloudinary.com' ||
      url.port ||
      url.username ||
      url.password ||
      url.search ||
      url.hash ||
      !url.pathname.startsWith(prefix)
    )
      return false;
    return /^(?:v\d+\/)?mcq-master\/question-images\/[a-zA-Z0-9_-]+\.(?:jpg|jpeg|png|webp)$/.test(
      url.pathname.slice(prefix.length)
    );
  } catch {
    return false;
  }
}

function parseImportImageMap(value) {
  if (value === undefined || value === '') return Object.create(null);
  if (typeof value === 'string') {
    if (value.length > 75000) throw new Error('Image map is too large.');
    try {
      value = JSON.parse(value);
    } catch {
      throw new Error('Image map must be valid JSON.');
    }
  }
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('Image map must be an object.');
  const entries = Object.entries(value);
  if (entries.length > 30) throw new Error('Attach at most 30 images per import.');
  const result = Object.create(null);
  const names = new Set();
  for (const [name, url] of entries) {
    const identity = name.normalize('NFC').toLowerCase();
    if (
      !name ||
      name.length > 255 ||
      name !== name.trim() ||
      /[\\/\x00-\x1f]/.test(name) ||
      !/\.(?:jpe?g|png|webp)$/i.test(name) ||
      names.has(identity) ||
      !isQuestionImageUrl(url)
    )
      throw new Error(
        'Image map requires unique image filenames and URLs uploaded to this Cloudinary question image folder.'
      );
    names.add(identity);
    result[name] = url;
  }
  return result;
}

module.exports = { uploadQuestionImage, isQuestionImageUrl, parseImportImageMap };
