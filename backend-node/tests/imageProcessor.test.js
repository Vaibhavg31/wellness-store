import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { processImage } from '../src/lib/imageProcessor.js';

const picture = (width, height, format) => sharp({ create: { width, height, channels: 3, background: '#602460' } })[format]().toBuffer();

// The result keeps the same name for these, so the file is read and written in place (this used to fail on Windows).
for (const [format, ext] of [['webp', 'webp'], ['jpeg', 'jpg'], ['png', 'png']]) {
    test(`a small ${ext} upload is processed in place and stays readable`, async () => {
        const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'chikit-img-'));
        const file = path.join(dir, `photo.${ext}`);
        await fs.writeFile(file, await picture(500, 400, format));
        assert.equal(await processImage(file, ext), ext);
        const meta = await sharp(await fs.readFile(file)).metadata();
        assert.equal(meta.width, 500);
        await fs.rm(dir, { recursive: true, force: true });
    });
}

test('a large png becomes a webp, scaled to 1600px, and the png is removed', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'chikit-img-'));
    const file = path.join(dir, 'big.png');
    await fs.writeFile(file, await picture(2400, 1800, 'png'));
    assert.equal(await processImage(file, 'png'), 'webp');
    assert.equal((await sharp(await fs.readFile(path.join(dir, 'big.webp'))).metadata()).width, 1600);
    await assert.rejects(fs.stat(file));
    await fs.rm(dir, { recursive: true, force: true });
});
