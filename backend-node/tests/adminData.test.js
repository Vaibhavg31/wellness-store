// Run with: npm --prefix backend-node test   (no database: the rows are stood in for here)
// What the admin panel sees and may save.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/app.js';
import { getPool } from '../src/lib/db.js';
import { signToken } from '../src/lib/auth.js';
import { OfferRepository } from '../src/repositories/offerRepository.js';
import { CouponRepository } from '../src/repositories/couponRepository.js';

const guestOrder = { id: 'order-guest', user_id: null, email: 'walkin@example.com', status: 'delivered', payment: 'cod', payment_status: 'cod', subtotal: 500, discount_amount: 0, delivery_fee: 49, total: 549, order_source: 'direct', created_at: '2026-11-01 10:00:00' };
getPool().query = async (sql) => {
    if (/FROM `?orders`?( o)?( WHERE|\s*$)/.test(sql) || sql.startsWith('SELECT * FROM `orders`')) return [[guestOrder]];
    if (sql.includes('FROM order_shipping WHERE')) return [[{ order_id: 'order-guest', name: 'Walk In', phone: '9876500000', address: 'a', city: 'Pune', state: 'MH', pincode: '411001' }]];
    return [[]];
};

const mix = { id: 'offer-mix', title: 'Any 3', kind: 'mix_match', price: 1499, pickCount: 3, allProducts: true, productIds: [], startsAt: '2026-11-01T00:00:00.000Z', endsAt: null, isEnabled: true };
const saved = [];
OfferRepository.prototype.getById = async (id) => (id === mix.id ? mix : null);
OfferRepository.prototype.updateOffer = async (id, body) => { saved.push(body); return { ...mix, ...body }; };
const coupon = { id: 'c1', code: 'SAVE', title: 'Save', type: 'flat', value: 100, minOrderAmount: 0, maxDiscount: 0, maxUses: 0, maxUsesPerUser: 0, audience: 'everyone', minPreviousOrders: 1, isEnabled: true };
CouponRepository.prototype.getById = async () => coupon;
CouponRepository.prototype.codeExists = async () => false;
CouponRepository.prototype.update = async (id, changes) => { saved.push(changes); return { ...coupon, ...changes }; };

const server = createApp().listen(0);
test.after(async () => { server.close(); await getPool().end(); });
const admin = signToken({ role: 'admin', email: 'admin@example.com' });
const call = async (method, path, body) => {
    const res = await fetch(`http://127.0.0.1:${server.address().port}/api${path}`, { method, headers: { 'content-type': 'application/json', authorization: `Bearer ${admin}` }, body: body && JSON.stringify(body) });
    return { status: res.status, body: await res.json() };
};

test('a customer who only ordered without an account is listed', async () => {
    const r = await call('GET', '/users/admin/all');
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const guest = r.body.find((u) => u.email === 'walkin@example.com');
    assert.ok(guest, `listed: ${r.body.map((u) => u.email).join(', ') || 'nobody'}`);
    assert.equal(guest.isGuest, true);
    assert.equal(guest.name, 'Walk In');
});

test('an offer cannot be edited into a free box, a bad pick count or an end before its start', async () => {
    for (const body of [{ price: 0 }, { price: -5 }, { price: 99.5 }, { pickCount: 40 }, { endsAt: '2026-10-01T00:00:00.000Z' }, { kind: 'bogo' }]) {
        const r = await call('PUT', '/offers/offer-mix', body);
        assert.equal(r.status, 400, `${JSON.stringify(body)} → ${r.status}`);
    }
    assert.equal(saved.length, 0);
});

test('ordinary offer edits still save: switching off, new price', async () => {
    saved.length = 0;
    assert.equal((await call('PUT', '/offers/offer-mix', { isEnabled: false })).status, 200);
    assert.equal((await call('PUT', '/offers/offer-mix', { price: 1299 })).status, 200);
    assert.equal(saved.length, 2);
    assert.equal((await call('PUT', '/offers/nope', { price: 10 })).status, 404);
});

test('coupon fields that would break the database are refused with a clear message', async () => {
    saved.length = 0;
    for (const body of [{ minPreviousOrders: 'abc' }, { title: 'x'.repeat(300) }, { description: 'x'.repeat(3000) }, { title: { a: 1 } }]) {
        const r = await call('PUT', '/coupons/c1', body);
        assert.equal(r.status, 400, `${JSON.stringify(body).slice(0, 60)} → ${r.status} ${JSON.stringify(r.body).slice(0, 80)}`);
    }
    assert.equal(saved.length, 0);
    assert.equal((await call('PUT', '/coupons/c1', { title: 'New title', minPreviousOrders: 2 })).status, 200);
});
