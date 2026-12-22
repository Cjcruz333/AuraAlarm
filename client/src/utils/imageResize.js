export const DEFAULT_LOVED_ONE_PHOTO = 'https://images.unsplash.com/photo-1494790108377-be9c29b29330?w=600&auto=format&fit=crop&q=80';

const isHeicFile = (file) => {
  const type = String(file?.type || '').toLowerCase();
  const name = String(file?.name || '').toLowerCase();
  return type === 'image/heic' || type === 'image/heif' || name.endsWith('.heic') || name.endsWith('.heif');
};

export async function resizeImageToJpeg(file, { maxDim = 600, quality = 0.85, maxBytes = 1024 * 1024, filename = 'photo.jpg' } = {}) {
  if (!file) throw new Error('No image selected.');

  const heic = isHeicFile(file);
  const name = String(file.name || '').toLowerCase();
  const looksLikeImage =
    (file.type && file.type.startsWith('image/')) ||
    /\.(jpe?g|png|webp|gif|bmp|heic|heif)$/i.test(name);

  if (!looksLikeImage) {
    throw new Error('Unsupported file type. Please choose a JPEG, PNG, or WebP image.');
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error(
        heic
          ? 'HEIC images are not supported by this browser. Please choose a JPEG, PNG, or WebP image.'
          : 'Could not read image file. Please choose a valid JPEG, PNG, or WebP image.'
      ));
      el.src = objectUrl;
    });

    const srcW = img.naturalWidth || img.width;
    const srcH = img.naturalHeight || img.height;
    if (!srcW || !srcH) {
      throw new Error('Invalid image dimensions.');
    }

    const scale = Math.min(1, maxDim / Math.max(srcW, srcH));
    const targetW = Math.max(1, Math.round(srcW * scale));
    const targetH = Math.max(1, Math.round(srcH * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Image processing is not available in this browser.');

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, targetW, targetH);
    ctx.drawImage(img, 0, 0, targetW, targetH);

    const toJpegBlob = (q) => new Promise((resolve, reject) => {
      canvas.toBlob(
        (blob) => (blob ? resolve(blob) : reject(new Error('Failed to encode JPEG image.'))),
        'image/jpeg',
        q
      );
    });

    let blob = await toJpegBlob(quality);
    if (blob.size > maxBytes * 0.95) {
      blob = await toJpegBlob(0.7);
    }
    if (blob.size > maxBytes) {
      const mb = Math.round((maxBytes / (1024 * 1024)) * 10) / 10;
      throw new Error(`Processed image is still over ${mb} MB. Please choose a smaller file.`);
    }

    return new File([blob], filename, { type: 'image/jpeg' });
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
