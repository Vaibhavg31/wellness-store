// Run with: npm --prefix backend-node test
// Every bundled product picture has the smaller copies the shop asks for, so none can show as a broken picture.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const dir = fileURLToPath(new URL('../../public/catalog/products/', import.meta.url));
const files = fs.readdirSync(dir).filter((f) => f.endsWith('.webp'));
const originals = files.filter((f) => !/-(240|600)\.webp$/.test(f));

test('bundled product pictures have 240 and 600 pixel copies, each smaller than the original', () => {
    assert.ok(originals.length >= 10);
    for (const file of originals) {
        assert.match(file, /^[a-z0-9]+-\d\.webp$/, `${file}: the shop only knows this naming`);
        const full = fs.statSync(dir + file).size;
        for (const width of [240, 600]) {
            const copy = file.replace(/\.webp$/, `-${width}.webp`);
            assert.ok(files.includes(copy), `${copy} is missing: run node scripts/catalog-art/sizes.mjs`);
            assert.ok(fs.statSync(dir + copy).size < full, copy);
        }
    }
});
