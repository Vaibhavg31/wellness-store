// Run with: npm --prefix backend-node test   (no database needed)
// Every address of the API, tried by a stranger and by a customer; and one customer reaching for another's order.
// A new route that is neither listed as public or customer here, nor guarded, fails this test.
import test from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';
import { createApp } from '../src/app.js';
import { getPool } from '../src/lib/db.js';
import { signToken } from '../src/lib/auth.js';
import { UserRepository } from '../src/repositories/userRepository.js';
import { OrderRepository } from '../src/repositories/orderRepository.js';

process.env.APP_ENV = 'production';
const PUBLIC = new Set([
    'GET /settings', 'GET /banners', 'GET /reviews', 'GET /reviews/eligibility', 'GET /categories', 'GET /categories/:slug', 'GET /products', 'GET /products/trending', 'GET /products/:id',
    'GET /coupons/public', 'POST /coupons/validate', 'POST /coupons/auto-apply', 'POST /feedback', 'POST /newsletter/subscribe', 'POST /spin', 'POST /offer/unlock', 'GET /offers', 'GET /offers/:slug', 'GET /club/info', 'GET /bundles',
    'POST /auth/register', 'POST /auth/login', 'POST /auth/forgot-password', 'POST /auth/reset-password', 'POST /auth/verify-email', 'POST /auth/resend-verification', 'POST /auth/google', 'POST /auth/admin/login',
    'GET /orders/reasons', 'POST /webhooks/razorpay', 'POST /orders/track', 'POST /orders/quote', 'POST /track',
]);
const CUSTOMER = new Set([
    'GET /auth/me', 'PUT /auth/profile', 'POST /auth/change-password', 'POST /auth/verify-phone', 'POST /auth/send-phone-otp', 'POST /auth/resend-phone-otp', 'POST /auth/confirm-phone-otp',
    'GET /users/addresses', 'POST /users/addresses', 'PUT /users/addresses/:id', 'DELETE /users/addresses/:id', 'PUT /users/addresses/:id/default',
    'GET /orders', 'GET /orders/:id', 'POST /orders', 'POST /orders/verify-payment', 'POST /orders/:id/pay', 'POST /orders/:id/payment-failed', 'POST /orders/:id/check-payment', 'POST /orders/:id/pay-on-delivery', 'POST /orders/:id/cancel', 'POST /orders/:id/return', 'POST /orders/cancel-pending',
    'POST /reviews', 'POST /upload/review-images', 'GET /club/status', 'POST /club/email-otp/send', 'POST /club/email-otp/verify', 'POST /club/join',
]);

UserRepository.prototype.isBlocked = async () => false;
const theirs = { id: 'order-theirs', userId: 'someone-else', status: 'placed', payment: 'razorpay', paymentStatus: 'pending', razorpayOrderId: 'order_x', items: [], statusHistory: [], shipping: { phone: '9876543210', city: 'Pune' }, email: 'them@example.com', total: 549, adminNotes: 'private note' };
OrderRepository.prototype.getById = async (id) => (id === theirs.id ? theirs : null);
getPool().query = async () => [[]];

const app = createApp();
const routes = [];
for (const layer of app._router.stack) {
    for (const inner of layer.handle?.stack ?? []) {
        if (inner.route) for (const method of Object.keys(inner.route.methods)) routes.push({ method: method.toUpperCase(), path: inner.route.path });
    }
}
const server = app.listen(0);
test.after(async () => { server.close(); await getPool().end(); });
const call = async (method, path, token, body = {}) => {
    const res = await fetch(`http://127.0.0.1:${server.address().port}/api${path}`, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, ...(method === 'GET' ? {} : { body: JSON.stringify(body) }) });
    return { status: res.status, text: await res.text() };
};
const api = routes.filter((r) => !['/sitemap.xml', '/robots.txt'].includes(r.path));
const url = (path) => path.replace(/:\w+/g, 'x');
const expired = jwt.sign({ role: 'admin', iat: 1, exp: 2 }, process.env.JWT_SECRET || 'unused');
const customer = signToken({ role: 'customer', userId: 'me', email: 'me@example.com' });

test('the list of routes was found', () => assert.ok(api.length > 100, `${api.length} routes`));

test('a stranger, a forged token and an expired token reach only the public addresses', async () => {
    const forged = jwt.sign({ role: 'admin', super: true, email: 'x@example.com', exp: Math.floor(Date.now() / 1000) + 600 }, 'chikit-dev-secret-change-in-production');
    const unsigned = `${Buffer.from('{"alg":"none","typ":"JWT"}').toString('base64url')}.${Buffer.from('{"role":"admin","super":true}').toString('base64url')}.`;
    const open = [];
    for (const { method, path } of api) {
        if (PUBLIC.has(`${method} ${path}`)) continue;
        for (const [who, token] of [['nobody', null], ['forged', forged], ['unsigned', unsigned], ['expired', expired], ['nonsense', 'abc.def.ghi']]) {
            const r = await call(method, url(path), token);
            if (![401, 403].includes(r.status)) open.push(`${who}: ${method} ${path} → ${r.status}`);
        }
    }
    assert.deepEqual(open, []);
});

test('a signed-in customer cannot use any Studio address', async () => {
    const open = [];
    for (const { method, path } of api) {
        const key = `${method} ${path}`;
        if (PUBLIC.has(key) || CUSTOMER.has(key)) continue;
        const r = await call(method, url(path), customer);
        if (![401, 403].includes(r.status)) open.push(`${key} → ${r.status}`);
    }
    assert.deepEqual(open, []);
});

test("another customer's order looks as if it does not exist, whatever is asked of it", async () => {
    for (const [method, path, body] of [
        ['GET', '/orders/order-theirs'], ['POST', '/orders/order-theirs/pay'], ['POST', '/orders/order-theirs/payment-failed'], ['POST', '/orders/order-theirs/check-payment'], ['POST', '/orders/order-theirs/pay-on-delivery'],
        ['POST', '/orders/order-theirs/cancel', { reason: 'changed_mind' }], ['POST', '/orders/order-theirs/return', { reason: 'damaged' }], ['POST', '/orders/cancel-pending', { orderId: 'order-theirs' }],
        ['POST', '/orders/verify-payment', { orderId: 'order-theirs', razorpayOrderId: 'order_x', razorpayPaymentId: 'pay_x', razorpaySignature: 'sig' }],
    ]) {
        const r = await call(method, path, customer, body);
        assert.equal(r.status, 404, `${method} ${path} → ${r.status} ${r.text.slice(0, 120)}`);
        assert.doesNotMatch(r.text, /private note|them@example/);
    }
});

test('order tracking needs the right email or phone, and never shows the street address or notes', async () => {
    assert.equal((await call('POST', '/orders/track', null, { orderId: 'order-theirs', contact: 'wrong@example.com' })).status, 404);
    assert.equal((await call('POST', '/orders/track', null, { orderId: 'order-theirs', contact: '9000000000' })).status, 404);
    const r = await call('POST', '/orders/track', null, { orderId: 'order-theirs', contact: '+91 98765 43210' });
    assert.equal(r.status, 200, r.text);
    assert.doesNotMatch(r.text, /private note|them@example|someone-else|razorpay_signature|9876543210/);
});
