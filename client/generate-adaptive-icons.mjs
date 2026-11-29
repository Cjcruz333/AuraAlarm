// Enhanced icon generator for AuraAlarm Android assets
// Implements:
// 1. Tight crop of logo artwork (no extra margins)
// 2. Adaptive icon foreground filling 85-90% of safe zone (center 66% of 108dp)
// 3. Solid dark navy background matching the logo's edge/background color
// 4. Legacy full-bleed square icon for older Android versions
// 5. Splash screen update

import sharp from 'sharp';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const svgPath = path.join(__dirname, 'public', 'icons', 'icon.svg');
const resourcesDir = path.join(__dirname, 'resources');

if (!fs.existsSync(resourcesDir)) {
  fs.mkdirSync(resourcesDir, { recursive: true });
}

const svgRaw = fs.readFileSync(svgPath, 'utf8');

// The brand dark navy color from the logo
const DARK_NAVY = { r: 14, g: 17, b: 56 }; // #0e1138 / deep navy brand

// Extract the artwork without the background rect
const svgArtworkOnly = svgRaw.replace(/<rect width="512" height="512" fill="url\(#bg\)"\/>/, '');

// Render high-res artwork with transparent background
const renderedArtwork = await sharp(Buffer.from(svgArtworkOnly), { density: 300 })
  .resize(2048, 2048)
  .png()
  .toBuffer();

// Trim tightly to the actual artwork bounding box
const trimmed = await sharp(renderedArtwork)
  .trim()
  .toBuffer({ resolveWithObject: true });

console.log(`Trimmed artwork bounds: ${trimmed.info.width}x${trimmed.info.height}`);

// ---------------------------------------------------------------------
// 1. icon-background.png (1024x1024)
// Solid dark navy matching the brand logo
// ---------------------------------------------------------------------
await sharp({
  create: {
    width: 1024,
    height: 1024,
    channels: 3,
    background: DARK_NAVY
  }
})
  .png()
  .toFile(path.join(resourcesDir, 'icon-background.png'));
console.log('✅ 1. resources/icon-background.png (1024x1024 solid dark navy #0e1138)');

// ---------------------------------------------------------------------
// 2. icon-foreground.png (1024x1024)
// Artwork scaled to fill 88% of safe zone (safe zone is 682px diameter -> 600px height)
// Centered on a completely transparent 1024x1024 canvas
// ---------------------------------------------------------------------
const targetHeight = 600; // 88% of 682px safe zone
const targetWidth = Math.round(targetHeight * (trimmed.info.width / trimmed.info.height));

const resizedArtwork = await sharp(trimmed.data)
  .resize(targetWidth, targetHeight, { fit: 'contain' })
  .png()
  .toBuffer();

const offsetX = Math.round((1024 - targetWidth) / 2);
const offsetY = Math.round((1024 - targetHeight) / 2);

await sharp({
  create: {
    width: 1024,
    height: 1024,
    channels: 4,
    background: { r: 0, g: 0, b: 0, alpha: 0 }
  }
})
  .composite([{ input: resizedArtwork, top: offsetY, left: offsetX }])
  .png()
  .toFile(path.join(resourcesDir, 'icon-foreground.png'));
console.log(`✅ 2. resources/icon-foreground.png (1024x1024, artwork ${targetWidth}x${targetHeight} placed at offset (${offsetX}, ${offsetY}))`);

// ---------------------------------------------------------------------
// 3. icon-only.png (1024x1024)
// Legacy / non-adaptive icon for older Android versions
// Fills the full square with dark navy background and prominent logo (840px height)
// ---------------------------------------------------------------------
const legacyHeight = 840; // Fills ~82% of the full square
const legacyWidth = Math.round(legacyHeight * (trimmed.info.width / trimmed.info.height));

const legacyArtwork = await sharp(trimmed.data)
  .resize(legacyWidth, legacyHeight, { fit: 'contain' })
  .png()
  .toBuffer();

const legacyOffsetX = Math.round((1024 - legacyWidth) / 2);
const legacyOffsetY = Math.round((1024 - legacyHeight) / 2);

// Background can also use the subtle radial gradient from the original SVG for legacy icon
const svgBgOnly = svgRaw
  .replace(/<circle[\s\S]*?<\/svg>/, '</svg>'); // keep defs and rect only

const bgBuffer = await sharp(Buffer.from(svgRaw), { density: 300 })
  .resize(1024, 1024)
  .png()
  .toBuffer();

await sharp({
  create: {
    width: 1024,
    height: 1024,
    channels: 3,
    background: DARK_NAVY
  }
})
  .composite([
    { input: bgBuffer, top: 0, left: 0 },
    { input: legacyArtwork, top: legacyOffsetY, left: legacyOffsetX }
  ])
  .png()
  .toFile(path.join(resourcesDir, 'icon-only.png'));
console.log(`✅ 3. resources/icon-only.png (1024x1024, legacy full-square icon with ${legacyWidth}x${legacyHeight} artwork)`);

// ---------------------------------------------------------------------
// 4. splash.png & splash-dark.png (2732x2732)
// High-res centered logo on dark background
// ---------------------------------------------------------------------
const splashLogoHeight = 900;
const splashLogoWidth = Math.round(splashLogoHeight * (trimmed.info.width / trimmed.info.height));

const splashArtwork = await sharp(trimmed.data)
  .resize(splashLogoWidth, splashLogoHeight, { fit: 'contain' })
  .png()
  .toBuffer();

const splashOffsetX = Math.round((2732 - splashLogoWidth) / 2);
const splashOffsetY = Math.round((2732 - splashLogoHeight) / 2);

await sharp({
  create: {
    width: 2732,
    height: 2732,
    channels: 3,
    background: DARK_NAVY
  }
})
  .composite([{ input: splashArtwork, top: splashOffsetY, left: splashOffsetX }])
  .png()
  .toFile(path.join(resourcesDir, 'splash.png'));

await sharp({
  create: {
    width: 2732,
    height: 2732,
    channels: 3,
    background: DARK_NAVY
  }
})
  .composite([{ input: splashArtwork, top: splashOffsetY, left: splashOffsetX }])
  .png()
  .toFile(path.join(resourcesDir, 'splash-dark.png'));
console.log('✅ 4. resources/splash.png & splash-dark.png (2732x2732)');

console.log('\nAll resource icon files generated successfully!');
