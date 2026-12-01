// Run with: npm --prefix backend-node test   (no database needed)
// The shop's address answers over HTTPS only, and the protective headers are on every answer.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createApp } from '../src/app.js';
import { secureHosts } from '../src/lib/secureTransport.js';

process.env.FRONTEND_URL = 'https://chikit.co.in';
const server = createApp().listen(0);
test.after(() => server.close());

const ask = (path, headers, method = 'GET') => new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port: server.address().port, path, method, headers }, (res) => { res.resume(); res.on('end', () => resolve({ status: res.statusCode, headers: res.headers })); });
    req.on('error', reject);
    req.end();
});

test('plain http on the shop address goes to https, keeping the page and the method', async () => {
    const page = await ask('/login?redirect=%2Fcheckout', { host: 'chikit.co.in' });
    assert.equal(page.status, 308);
    assert.equal(page.headers.location, 'https://chikit.co.in/login?redirect=%2Fcheckout');
    const www = await ask('/api/auth/login', { host: 'WWW.chikit.co.in:80' }, 'POST');
    assert.equal(www.status, 308);
    assert.equal(www.headers.location, 'https://www.chikit.co.in/api/auth/login');
});

test('a request that came through the https proxy is served, and the browser is told to stay on https', async () => {
    const r = await ask('/healthz-not-a-page', { host: 'chikit.co.in', 'x-forwarded-proto': 'https' });
    assert.equal(r.headers.location, undefined);
    assert.equal(r.headers['strict-transport-security'], 'max-age=86400');
});

test('the health check, the bare server address and other names are left alone', async () => {
    for (const [path, host] of [['/healthz', 'chikit.co.in'], ['/healthz', '127.0.0.1:8000'], ['/nothing', '3.6.208.29'], ['/nothing', 'localhost:8080']]) {
        const r = await ask(path, { host });
        assert.notEqual(r.status, 308, `${host}${path}`);
        assert.equal(r.headers['strict-transport-security'], undefined);
    }
});

test('only an https shop address switches this on', () => {
    assert.deepEqual([...secureHosts('https://www.chikit.in/')], ['chikit.in', 'www.chikit.in']);
    for (const value of ['', 'http://localhost:8080', 'not a url', undefined]) assert.equal(secureHosts(value || '').size, 0, String(value));
});

test('every answer carries the browser protections and does not name the framework', async () => {
    const r = await ask('/healthz', { host: '127.0.0.1' });
    assert.equal(r.headers['x-content-type-options'], 'nosniff');
    assert.equal(r.headers['x-frame-options'], 'SAMEORIGIN');
    assert.equal(r.headers['referrer-policy'], 'strict-origin-when-cross-origin');
    assert.match(r.headers['content-security-policy'], /frame-ancestors 'self'/);
    assert.match(r.headers['content-security-policy'], /object-src 'none'/);
    assert.equal(r.headers['x-powered-by'], undefined);
});
