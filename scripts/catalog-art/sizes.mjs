// Makes the smaller copies of the bundled product pictures that cards and thumbnails load (name-240.webp, name-600.webp).
// Run after adding or changing a picture in public/catalog/products:  node scripts/catalog-art/sizes.mjs
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const sharp = createRequire(path.join(root, 'backend-node/package.json'))('sharp');
const dir = path.join(root, 'public/catalog/products');
const SIZES = [240, 600];

for (const file of fs.readdirSync(dir)) {
    if (!file.endsWith('.webp') || /-(240|600)\.webp$/.test(file)) continue;
    for (const width of SIZES) {
        const out = path.join(dir, file.replace(/\.webp$/, `-${width}.webp`));
        await sharp(path.join(dir, file)).resize({ width }).webp({ quality: 80 }).toFile(out);
    }
}
console.log('done');
