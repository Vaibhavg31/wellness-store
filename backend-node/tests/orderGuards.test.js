// Run with: npm --prefix backend-node test   (no database: accounts, coupons and orders are stood in for here)
// Placing orders when requests arrive together or twice: one coupon use per customer, one order per checkout.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/app.js';
import { getPool } from '../src/lib/db.js';
import { signToken } from '../src/lib/auth.js';
import { ProductRepository } from '../src/repositories/productRepository.js';
import { SettingsRepository } from '../src/repositories/settingsRepository.js';
import { CouponRepository } from '../src/repositories/couponRepository.js';
import { OrderRepository } from '../src/repositories/orderRepository.js';
import { UserRepository } from '../src/repositories/userRepository.js';

const slow = (v) => new Promise((r) => setTimeout(() => r(v), 15)); // a database answers after a moment: that is where races live
const orders = [];
let used = 0;
const coupons = {
    ONCE: { id: 'c-once', code: 'ONCE', type: 'flat', value: 100, isEnabled: true, maxUsesPerUser: 1, audience: 'everyone', minOrderAmount: 0, maxDiscount: 0, maxUses: 0, usageCount: 0 },
    FIRST: { id: 'c-first', code: 'FIRST', type: 'flat', value: 100, isEnabled: true, maxUsesPerUser: 0, audience: 'new_customers', minOrderAmount: 0, maxDiscount: 0, maxUses: 0, usageCount: 0 },
    BACK: { id: 'c-back', code: 'BACK', type: 'flat', value: 50, isEnabled: true, maxUsesPerUser: 0, audience: 'returning_customers', minPreviousOrders: 1, minOrderAmount: 0, maxDiscount: 0, maxUses: 0, usageCount: 0 },
};
CouponRepository.prototype.findByCode = async (code) => slow(coupons[code] ?? null);
CouponRepository.prototype.incrementUsage = async () => { used += 1; return true; };
CouponRepository.prototype.decrementUsage = async () => { used -= 1; };
ProductRepository.prototype.getPublicById = async (id) => slow({ id, title: 'Juice', price: 600, stock: 100, images: [], variants: [], hasVariants: false, memberPrice: null });
ProductRepository.prototype.adjustStock = async () => slow(true);
SettingsRepository.prototype.get = async () => ({ delivery: { fee: 49, freeThreshold: 999 }, payments: { codEnabled: true, onlinePaymentEnabled: true }, services: { otpEnabled: false, emailEnabled: false }, extras: { club: {} } });
UserRepository.prototype.isBlocked = async () => false;
UserRepository.prototype.getById = async (id) => slow({ id, email: `${id}@example.com`, phone: '', emailVerified: true, passwordHash: 'x', addresses: [] });
OrderRepository.prototype.create = async (order) => { await slow(); orders.push(order); return order; };
OrderRepository.prototype.getById = async (id) => orders.find((o) => o.id === id) ?? null;
// The two counting queries, answered from the list the way the database would answer their WHERE clauses.
const live = (o) => o.status !== 'cancelled';
const paidOnly = (sql, o) => !sql.includes("payment_status = 'paid'") || o.payment !== 'razorpay' || o.paymentStatus === 'paid';
getPool().query = async (sql, params = []) => {
    await slow();
    if (sql.includes('FROM orders WHERE coupon_code')) return [[{ count: orders.filter((o) => o.couponCode === params[0] && live(o) && paidOnly(sql, o) && o.userId === params[1]).length }]];
    if (sql.includes('FROM orders o WHERE o.status')) return [[{ count: orders.filter((o) => live(o) && (params.includes(o.userId) || params.includes(o.shipping.phone.replace(/\D/g, '').slice(-10)) || params.includes(o.email))).length }]];
    if (sql.includes('FROM orders WHERE user_id')) return [[{ count: orders.filter((o) => o.userId === params[0] && live(o) && paidOnly(sql, o)).length }]];
    if (sql.startsWith('SELECT `count`') || /^\s*SELECT/.test(sql)) return [[]];
    return [{ affectedRows: 1 }];
};

const server = createApp().listen(0);
test.after(async () => { server.close(); await getPool().end(); });
const reset = () => { orders.length = 0; used = 0; };
const place = async (userId, extra = {}) => {
    const res = await fetch(`http://127.0.0.1:${server.address().port}/api/orders`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${signToken({ role: 'customer', userId, email: `${userId}@example.com` })}` },
        body: JSON.stringify({ items: [{ productId: 'p1', quantity: 1 }], payment: 'cod', shipping: { name: 'Asha Rao', phone: '9876543210', address: '12 MG Road', city: 'Pune', state: 'Maharashtra', pincode: '411001' }, ...extra }),
    });
    return { status: res.status, body: await res.json() };
};

test('five orders at the same moment use a once-per-customer coupon once', async () => {
    reset();
    const results = await Promise.all(Array.from({ length: 5 }, () => place('u1', { couponCode: 'ONCE' })));
    assert.equal(results.filter((r) => r.status === 201).length, 1, JSON.stringify(results.map((r) => r.body.error || r.body.total)));
    assert.equal(orders.filter((o) => o.discountAmount > 0).length, 1);
    assert.equal(used, 1);
    assert.match(results.find((r) => r.status !== 201).body.error, /already used/);
});

test('a first-order coupon is not given twice to orders sent together, even from two accounts with one mobile number', async () => {
    reset();
    const results = await Promise.all([place('u2', { couponCode: 'FIRST' }), place('u3', { couponCode: 'FIRST' }), place('u2', { couponCode: 'FIRST' })]);
    assert.equal(results.filter((r) => r.status === 201).length, 1, JSON.stringify(results.map((r) => r.body.error || r.body.total)));
});

test('the same mobile number typed two ways still takes turns', async () => {
    reset();
    const shipping = (phone) => ({ shipping: { name: 'Asha Rao', phone, address: '12 MG Road', city: 'Pune', state: 'Maharashtra', pincode: '411001' }, couponCode: 'FIRST' });
    const results = await Promise.all([place('u11', shipping('+91 98765 43210')), place('u12', shipping('9876543210'))]);
    assert.equal(results.filter((r) => r.status === 201).length, 1, JSON.stringify(results.map((r) => r.body.error || r.body.total)));
});

test('an unpaid online order already holds the coupon', async () => {
    reset();
    orders.push({ id: 'o-pending', userId: 'u4', couponCode: 'ONCE', status: 'placed', payment: 'razorpay', paymentStatus: 'pending', shipping: { phone: '9000000000' }, email: 'u4@example.com' });
    const r = await place('u4', { couponCode: 'ONCE' });
    assert.equal(r.status, 400, JSON.stringify(r.body));
    assert.match(r.body.error, /waiting for payment|already used/);
});

test('an unpaid online order does not make someone a returning customer', async () => {
    reset();
    orders.push({ id: 'o-pending', userId: 'u5', status: 'placed', payment: 'razorpay', paymentStatus: 'pending', shipping: { phone: '9000000001' }, email: 'u5@example.com' });
    const r = await place('u5', { couponCode: 'BACK' });
    assert.equal(r.status, 400, JSON.stringify(r.body));
});

test('the same checkout sent again (double tap, retry after a lost answer) makes one order', async () => {
    reset();
    const together = await Promise.all([place('u6', { checkoutRef: 'ref-aaaa-1111' }), place('u6', { checkoutRef: 'ref-aaaa-1111' })]);
    const later = await place('u6', { checkoutRef: 'ref-aaaa-1111' });
    assert.equal(orders.length, 1, `${orders.length} orders`);
    for (const r of [...together, later]) {
        assert.ok(r.status === 200 || r.status === 201, JSON.stringify(r.body));
        assert.equal(r.body.id, orders[0].id);
    }
});

test('a new checkout, another customer, or a cancelled order starts a new order', async () => {
    reset();
    await place('u7', { checkoutRef: 'ref-bbbb-1' });
    await place('u7', { checkoutRef: 'ref-bbbb-2' });
    await place('u8', { checkoutRef: 'ref-bbbb-1' });
    assert.equal(orders.length, 3);
    orders[0].status = 'cancelled';
    const again = await place('u7', { checkoutRef: 'ref-bbbb-1' });
    assert.equal(again.status, 201);
    assert.equal(orders.length, 4);
});

test('the same bag ordered again after the first order was finished elsewhere is a new order, not the old one', async () => {
    reset();
    // Paid from My Orders (or switched to cash there) some time after checkout: the browser may still send the old checkout name.
    const first = await place('u13', { checkoutRef: 'ref-cccc-1' });
    assert.equal(first.status, 201);
    orders[0].createdAt = new Date(Date.now() - 10 * 60 * 1000).toISOString();
    orders[0].status = 'confirmed';
    const again = await place('u13', { checkoutRef: 'ref-cccc-1' });
    assert.equal(again.status, 201, JSON.stringify(again.body));
    assert.notEqual(again.body.id, first.body.id);
    assert.equal(orders.length, 2);
    // An online order still waiting for its payment is returned, however long ago it was made (until its hold ends).
    reset();
    const online = await place('u14', { checkoutRef: 'ref-cccc-2' });
    Object.assign(orders[0], { payment: 'razorpay', paymentStatus: 'pending', status: 'placed', createdAt: new Date(Date.now() - 10 * 60 * 1000).toISOString() });
    const retry = await place('u14', { checkoutRef: 'ref-cccc-2' });
    assert.equal(orders.length, 1, `${orders.length} orders, ${online.status} ${retry.status}`);
    assert.equal(retry.body.id, online.body.id);
});

test('two different customers ordering together are not held up or mixed', async () => {
    reset();
    const results = await Promise.all([place('u9', { couponCode: 'ONCE' }), place('u10', { couponCode: 'ONCE', shipping: { name: 'Ravi Kumar', phone: '9123456780', address: '4 Park St', city: 'Pune', state: 'Maharashtra', pincode: '411001' } })]);
    assert.deepEqual(results.map((r) => r.status), [201, 201], JSON.stringify(results.map((r) => r.body)));
    assert.equal(results[0].body.total, 549); // 600 - 100 + 49 delivery
});
