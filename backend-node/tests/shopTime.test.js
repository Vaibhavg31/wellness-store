// Run with: npm --prefix backend-node test   (no database needed)
// Date filters and export dates follow the day in India.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/app.js';
import { getPool } from '../src/lib/db.js';
import { signToken } from '../src/lib/auth.js';

const order = { id: 'order-night', user_id: 'u1', email: 'a@example.com', status: 'placed', payment: 'cod', payment_status: 'cod', subtotal: 500, discount_amount: 0, delivery_fee: 49, total: 549, order_source: 'website', created_at: '2026-11-30 20:40:00' }; // 02:10 on 1 December in India
const asked = [];
getPool().query = async (sql, params = []) => {
    if (/FROM (orders o|users WHERE)/.test(sql)) { asked.push(params); return [[order].filter(() => sql.includes('orders o') && params.every((p, i) => (i === 0 ? order.created_at >= p : order.created_at <= p)))]; }
    return [[]];
};
const server = createApp().listen(0);
test.after(async () => { server.close(); await getPool().end(); });
const get = async (path) => {
    const res = await fetch(`http://127.0.0.1:${server.address().port}/api${path}`, { headers: { authorization: `Bearer ${signToken({ role: 'admin' })}` } });
    return { status: res.status, text: await res.text() };
};

test('"1 December" means midnight to midnight in India', async () => {
    asked.length = 0;
    const r = await get('/orders/admin/all?from=2026-12-01&to=2026-12-01');
    assert.equal(r.status, 200, r.text);
    assert.deepEqual(asked[0], ['2026-11-30 18:30:00.000', '2026-12-01 18:29:59.999']);
    assert.deepEqual(JSON.parse(r.text).map((o) => o.id), ['order-night']); // an order at 2 a.m. belongs to that day
    assert.deepEqual(JSON.parse((await get('/orders/admin/all?from=2026-11-30&to=2026-11-30')).text), []);
});

test('customers are filtered by the same days', async () => {
    asked.length = 0;
    await get('/users/admin/all?from=2026-12-01&to=2026-12-02');
    assert.deepEqual(asked[0], ['2026-11-30 18:30:00.000', '2026-12-02 18:29:59.999']);
});

test('the order export shows India time', async () => {
    const r = await get('/orders/admin/export?format=csv');
    assert.equal(r.status, 200, r.text);
    assert.match(r.text, /Date \(India time\)/);
    assert.match(r.text, /order-night,2026-12-01 02:10,/);
});

test('a nonsense date does not break the list', async () => {
    for (const q of ['from=abc', 'to=2026-13-45', 'from=%27%3B--']) assert.equal((await get(`/orders/admin/all?${q}`)).status, 200, q);
});
