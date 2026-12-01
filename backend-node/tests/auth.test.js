// Run with: npm --prefix backend-node test   (no database: the few queries these routes make are stood in for here)
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createApp } from '../src/app.js';
import { getPool } from '../src/lib/db.js';
import { UserRepository } from '../src/repositories/userRepository.js';

const sha = (v) => crypto.createHash('sha256').update(v).digest('hex');
const dbTime = (ms) => new Date(ms).toISOString().slice(0, 19).replace('T', ' ');

const accounts = new Map([
    ['verified@example.com', { id: 'user-1', email: 'verified@example.com', name: 'Verified Person', passwordHash: 'x', emailVerified: true }],
    ['pending@example.com', { id: 'user-2', email: 'pending@example.com', name: 'Pending Person', passwordHash: 'x', emailVerified: false }],
    ['blocked@example.com', { id: 'user-3', email: 'blocked@example.com', name: 'Blocked Person', passwordHash: 'x', emailVerified: false, isBlocked: true }],
]);
const tokens = []; // { email, token_hash, expires_at }
const issue = (email, value, ms = 3600000) => tokens.push({ email, token_hash: sha(value), expires_at: dbTime(Date.now() + ms) });

UserRepository.prototype.findByEmail = async (email) => accounts.get(String(email).toLowerCase()) ?? null;
UserRepository.prototype.update = async (id, changes) => { const u = [...accounts.values()].find((a) => a.id === id); return Object.assign(u, changes); };
getPool().query = async (sql, params = []) => {
    if (sql.startsWith('SELECT * FROM email_verification_tokens')) return [tokens.filter((t) => t.email === params[0] && t.token_hash === params[1])];
    if (/^SELECT .* FROM rate_limits/.test(sql)) return [[]];
    return [{ affectedRows: 1 }];
};

const server = createApp().listen(0);
const post = async (body) => {
    const res = await fetch(`http://127.0.0.1:${server.address().port}/api/auth/verify-email`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    return { status: res.status, body: await res.json() };
};
test.after(async () => { server.close(); await getPool().end(); });

test('a made-up verification token never signs anyone in', async () => {
    for (const email of ['verified@example.com', 'pending@example.com']) {
        const r = await post({ email, token: 'made-up' });
        assert.equal(r.status, 400, `${email}: ${JSON.stringify(r.body)}`);
        assert.equal(r.body.token, undefined);
        assert.equal(r.body.user, undefined);
    }
});

test('the answer does not tell whether an account exists', async () => {
    const known = await post({ email: 'verified@example.com', token: 'made-up' });
    const unknown = await post({ email: 'nobody@example.com', token: 'made-up' });
    assert.deepEqual(known, unknown);
});

test("one person's link does not open another person's account", async () => {
    issue('pending@example.com', 'pending-link');
    const r = await post({ email: 'verified@example.com', token: 'pending-link' });
    assert.equal(r.status, 400);
    assert.equal(r.body.token, undefined);
});

test('an expired link is refused', async () => {
    issue('pending@example.com', 'old-link', -60000);
    const r = await post({ email: 'pending@example.com', token: 'old-link' });
    assert.equal(r.status, 400);
    assert.equal(r.body.token, undefined);
});

test('a blocked account is not signed in even with its own link', async () => {
    issue('blocked@example.com', 'blocked-link');
    const r = await post({ email: 'blocked@example.com', token: 'blocked-link' });
    assert.equal(r.status, 403);
    assert.equal(r.body.token, undefined);
});

test('the real link verifies the email and signs that person in', async () => {
    issue('pending@example.com', 'real-link');
    const r = await post({ email: 'pending@example.com', token: 'real-link' });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.ok(r.body.token);
    assert.equal(r.body.user.id, 'user-2');
});
