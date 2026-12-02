const { v2: cloudinary } = require('cloudinary');

function configureCloudinary() {
  const cloud_name = process.env.CLOUDINARY_CLOUD_NAME?.trim();
  const api_key = process.env.CLOUDINARY_API_KEY?.trim();
  const api_secret = process.env.CLOUDINARY_API_SECRET?.trim();
  if (!cloud_name || !api_key || !api_secret) {
    throw Object.assign(
      new Error('Image uploads require Cloudinary credentials in the API environment.'),
      { status: 503 }
    );
  }
  cloudinary.config({ cloud_name, api_key, api_secret, secure: true });
}

async function removeImage(publicId) {
  if (!publicId) return;
  try {
    await cloudinary.uploader.destroy(publicId, {
      resource_type: 'image',
      invalidate: true,
      timeout: 15000,
    });
  } catch {
    console.warn('Cloudinary image cleanup failed; an unused asset may remain.');
  }
}

module.exports = { configureCloudinary, removeImage };
