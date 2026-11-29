// Script to generate icon PNGs for @capacitor/assets
// Reads icon.svg and produces resources/icon-only.png, icon-foreground.png, icon-background.png, splash.png
import sharp from 'sharp';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const svgPath = path.join(__dirname, 'public', 'icons', 'icon.svg');
const resourcesDir = path.join(__dirname, 'resources');

// Ensure resources dir exists
if (!fs.existsSync(resourcesDir)) {
  fs.mkdirSync(resourcesDir, { recursive: true });
  console.log('Created resources/ directory');
}

const svgBuffer = fs.readFileSync(svgPath);

// 1. icon-only.png: 1024x1024 full logo with solid background (Capacitor uses this for legacy icons)
await sharp(svgBuffer)
  .resize(1024, 1024, { fit: 'contain', background: { r: 23, g: 26, b: 84, alpha: 1 } })
  .flatten({ background: { r: 23, g: 26, b: 84 } })
  .png()
  .toFile(path.join(resourcesDir, 'icon-only.png'));
console.log('✅ icon-only.png (1024x1024)');

// 2. icon-foreground.png: 1024x1024 with logo centered in 66% safe zone (680x680), transparent bg
// The logo itself has a solid background in the SVG - we need to place it scaled down
// centered within a transparent 1024x1024 canvas
const safeSize = Math.round(1024 * 0.66); // 676px - logo safe area
const logoBuffer = await sharp(svgBuffer)
  .resize(safeSize, safeSize, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
  .png()
  .toBuffer();

const offset = Math.round((1024 - safeSize) / 2);
await sharp({
  create: { width: 1024, height: 1024, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } }
})
  .composite([{ input: logoBuffer, top: offset, left: offset }])
  .png()
  .toFile(path.join(resourcesDir, 'icon-foreground.png'));
console.log('✅ icon-foreground.png (1024x1024, logo in 66% safe zone, transparent bg)');

// 3. icon-background.png: 1024x1024 solid deep brand blue (matches the logo background color)
await sharp({
  create: { width: 1024, height: 1024, channels: 3, background: { r: 23, g: 26, b: 84 } }
})
  .png()
  .toFile(path.join(resourcesDir, 'icon-background.png'));
console.log('✅ icon-background.png (1024x1024 solid #17 1a54 blue)');

// 4. splash.png: 2732x2732 for Capacitor splash screen - logo centered on dark background
const splashLogoSize = Math.round(2732 * 0.33); // ~900px
const splashLogoBuffer = await sharp(svgBuffer)
  .resize(splashLogoSize, splashLogoSize, { fit: 'contain', background: { r: 23, g: 26, b: 84, alpha: 1 } })
  .flatten({ background: { r: 23, g: 26, b: 84 } })
  .png()
  .toBuffer();

const splashOffset = Math.round((2732 - splashLogoSize) / 2);
await sharp({
  create: { width: 2732, height: 2732, channels: 3, background: { r: 23, g: 26, b: 84 } }
})
  .composite([{ input: splashLogoBuffer, top: splashOffset, left: splashOffset }])
  .png()
  .toFile(path.join(resourcesDir, 'splash.png'));
console.log('✅ splash.png (2732x2732)');

// 5. splash-dark.png: same as splash (dark theme)
await sharp({
  create: { width: 2732, height: 2732, channels: 3, background: { r: 23, g: 26, b: 84 } }
})
  .composite([{ input: splashLogoBuffer, top: splashOffset, left: splashOffset }])
  .png()
  .toFile(path.join(resourcesDir, 'splash-dark.png'));
console.log('✅ splash-dark.png (2732x2732)');

console.log('\nAll icon files generated in resources/');
