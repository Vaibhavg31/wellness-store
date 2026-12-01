// Run with: npm --prefix backend-node test   (no database needed)
// Uploads are refused before the file is read when the sender may not upload, and a refusal says why.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import jwt from 'jsonwebtoken';
import { createApp } from '../src/app.js';
import { getPool, initDatabase, uploadsDirPath } from '../src/lib/db.js';
import { signToken, verifyToken } from '../src/lib/auth.js';
import { UserRepository } from '../src/repositories/userRepository.js';

const base = fs.mkdtempSync(path.join(os.tmpdir(), 'chikit-up-'));
initDatabase(base);
fs.writeFileSync(path.join(uploadsDirPath(), 'ok.txt'), 'mine');
fs.mkdirSync(`${uploadsDirPath()}-private`);
fs.writeFileSync(path.join(`${uploadsDirPath()}-private`, 'secret.txt'), 'not yours');
UserRepository.prototype.isBlocked = async () => false;
let count = 0;
getPool().query = async (sql) => {
    if (sql.startsWith('SELECT `count`')) return [count ? [{ count, active: 1 }] : []];
    if (sql.startsWith('INSERT INTO rate_limits') || sql.startsWith('UPDATE rate_limits')) { count += 1; return [{}]; }
    return [{ affectedRows: 1 }];
};
const server = createApp().listen(0);
test.after(async () => { server.close(); await getPool().end(); fs.rmSync(base, { recursive: true, force: true }); });
const url = (p) => `http://127.0.0.1:${server.address().port}${p}`;
const send = async (route, field, bytes, token, name = 'photo.jpg') => {
    const form = new FormData();
    form.append(field, new Blob([Buffer.alloc(bytes, 1)]), name);
    const res = await fetch(url(`/api${route}`), { method: 'POST', body: form, headers: token ? { authorization: `Bearer ${token}` } : {} });
    return { status: res.status, body: await res.json() };
};
const admin = signToken({ role: 'admin', email: 'a@example.com' });
const customer = signToken({ role: 'customer', userId: 'u1' });
const MB = 1024 * 1024;

test('a stranger is turned away before the file is looked at', async () => {
    for (const [route, field] of [['/upload', 'image'], ['/upload/multiple', 'images'], ['/upload/video', 'video'], ['/upload/review-images', 'images']]) {
        const r = await send(route, field, 25 * MB);
        assert.equal(r.status, 401, `${route}: ${r.status} ${JSON.stringify(r.body)}`);
    }
    assert.equal((await send('/upload', 'image', 100, customer)).status, 403);
});

test('a file that is too large is refused with the limit in words', async () => {
    const photo = await send('/upload', 'image', 6 * MB, admin);
    assert.equal(photo.status, 413);
    assert.match(photo.body.error, /too large.*5 MB/i);
    const review = await send('/upload/review-images', 'images', 4 * MB, customer);
    assert.equal(review.status, 413);
    assert.match(review.body.error, /too large.*3 MB/i);
    const video = await send('/upload/video', 'video', 21 * MB, admin, 'clip.mp4');
    assert.match(video.body.error, /too large.*20 MB/i);
});

test('a customer can send review photos only so many times an hour', async () => {
    count = 30;
    const r = await send('/upload/review-images', 'images', 100, customer);
    assert.equal(r.status, 429, JSON.stringify(r.body));
});

test('only files inside the uploads folder are served', async () => {
    assert.equal((await fetch(url('/uploads/ok.txt'))).status, 200);
    for (const p of ['/uploads/..%2Fuploads-private%2Fsecret.txt', '/uploads/%2e%2e%2fuploads-private%2fsecret.txt', '/uploads/..%5cuploads-private%5csecret.txt']) {
        const res = await fetch(url(p));
        assert.notEqual((await res.text()), 'not yours', p);
    }
});

test('outside development the public example secret never signs anyone in', async () => {
    const saved = { s: process.env.JWT_SECRET, e: process.env.APP_ENV };
    for (const value of [undefined, 'chikit-dev-secret-change-in-production']) {
        if (value === undefined) delete process.env.JWT_SECRET; else process.env.JWT_SECRET = value;
        process.env.APP_ENV = 'production';
        const forged = jwt.sign({ role: 'admin', exp: Math.floor(Date.now() / 1000) + 600 }, 'chikit-dev-secret-change-in-production');
        assert.throws(() => verifyToken(forged), /invalid signature/);
        assert.equal(verifyToken(signToken({ role: 'admin' })).role, 'admin'); // the shop's own tokens still work
    }
    if (saved.s === undefined) delete process.env.JWT_SECRET; else process.env.JWT_SECRET = saved.s;
    if (saved.e === undefined) delete process.env.APP_ENV; else process.env.APP_ENV = saved.e;
});
