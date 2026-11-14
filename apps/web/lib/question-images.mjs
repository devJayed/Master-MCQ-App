export const MAX_IMAGE_BYTES = 3 * 1024 * 1024;
export const MAX_IMPORT_IMAGES = 30;

export function applyUploadedImage({ ids, blocks }, id, language, expectedUrl, url) {
  const target = ids.indexOf(id);
  if (
    target < 0 ||
    blocks[target]?.[language]?.type !== 'image' ||
    blocks[target][language].url !== expectedUrl
  )
    return null;
  return blocks.map((block, index) =>
    index === target ? { ...block, [language]: { ...block[language], url } } : block
  );
}

export function validateQuestionImage(file) {
  if (
    !file ||
    !['image/jpeg', 'image/png', 'image/webp'].includes(file.type) ||
    !file.size ||
    file.size > MAX_IMAGE_BYTES
  ) {
    throw new Error('Choose a JPEG, PNG or WebP image up to 3 MB.');
  }
}

export function validateImportImages(files) {
  if (files.length > MAX_IMPORT_IMAGES) throw new Error('Attach at most 30 images per import.');
  const names = new Set();
  for (const file of files) {
    validateQuestionImage(file);
    const identity = file.name.normalize('NFC').toLowerCase();
    if (
      !file.name ||
      file.name !== file.name.trim() ||
      file.name.length > 255 ||
      /[\\/\u0000-\u001f\u007f]/.test(file.name) ||
      !/\.(jpe?g|png|webp)$/i.test(file.name) ||
      names.has(identity)
    ) {
      throw new Error('Each attachment must have a unique filename without folder paths.');
    }
    names.add(identity);
  }
}

// Keep successful uploads across validation retries, including partially failed batches.
export async function uploadImportImages(files, upload, cache) {
  validateImportImages(files);
  const imageMap = Object.create(null);
  for (const file of files) {
    if (!cache.has(file)) cache.set(file, await upload(file));
    imageMap[file.name] = cache.get(file);
  }
  return imageMap;
}
