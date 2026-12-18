// Run with: npm --prefix backend-node test   (no database needed)
// The admin Orders page: the shop's own cancel reasons, who cancelled, and exports that follow the page's filters.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/app.js';
import { getPool } from '../src/lib/db.js';
import { signToken } from '../src/lib/auth.js';
import { OrderRepository } from '../src/repositories/orderRepository.js';

const order = (id, status, more = {}) => ({
    id, status, createdAt: '2026-12-10T06:00:00Z', orderSource: 'website', payment: 'cod', total: 500, subtotal: 500, items: [{ title: 'Juice', quantity: 1, price: 500 }],
    shipping: { name: 'Asha', city: 'Pune' }, ...more,
});
const all = [
    order('o-new', 'placed'),
    order('o-ship', 'shipped'),
    order('o-done', 'delivered'),
    order('o-c-cust', 'cancelled', { cancelledBy: 'customer', cancelReason: 'I changed my mind' }),
    order('o-c-shop', 'cancelled', { cancelledBy: 'admin', cancelReason: 'Item is out of stock' }),
    order('o-ret', 'delivered', { returnStatus: 'requested' }),
];
let asked = [];
OrderRepository.prototype.listAdminFiltered = async (filters) => { asked.push(filters); return all; };
OrderRepository.prototype.getById = async (id) => all.find((o) => o.id === id) || null;
getPool().query = async () => [[]];
const server = createApp().listen(0);
test.after(async () => { server.close(); await getPool().end(); });
const call = (method, path, body) => fetch(`http://127.0.0.1:${server.address().port}/api${path}`, {
    method, headers: { 'content-type': 'application/json', authorization: `Bearer ${signToken({ role: 'admin' })}` }, body: body ? JSON.stringify(body) : undefined,
});
const csvIds = async (res) => (await res.text()).split('\r\n').slice(1).filter(Boolean).map((line) => line.split(',')[0]);

test('the shop has its own list of cancel reasons, apart from the customer list', async () => {
    const body = await (await call('GET', '/orders/reasons')).json();
    assert.ok(body.adminCancel.length >= 5);
    const customerIds = new Set(body.cancel.map((r) => r.id));
    assert.ok(body.adminCancel.some((r) => r.id === 'out_of_stock' && !customerIds.has(r.id)));
    assert.ok(body.adminCancel.every((r) => r.id && r.label));
});

test('cancelling several orders at once needs one of the shop\'s own reasons', async () => {
    const none = await call('POST', '/orders/admin/bulk-status', { ids: ['o-new'], status: 'cancelled' });
    assert.equal(none.status, 400);
    const customerReason = await call('POST', '/orders/admin/bulk-status', { ids: ['o-new'], status: 'cancelled', reason: 'changed_mind' });
    assert.equal(customerReason.status, 400);
});

test('an export of the Cancelled tab holds only cancelled orders, with who cancelled', async () => {
    const res = await call('GET', '/orders/admin/export?format=csv&view=cancelled&cancelledBy=admin&source=website&from=2026-12-01&to=2026-12-18');
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-disposition'), /chikit-orders-website-orders-cancelled-cancelled-by-admin-2026-12-01-to-2026-12-18\.csv/);
    const text = await res.text();
    assert.match(text.split('\r\n')[0], /Cancelled By/);
    assert.equal(asked.at(-1).cancelledBy, 'admin');
    assert.equal(asked.at(-1).source, 'website');
    assert.ok(text.includes('o-c-shop,') && text.includes('o-c-cust,'));
    assert.ok(!text.includes('o-new,') && !text.includes('o-done,'));
});

test('each Orders tab exports exactly its own orders', async () => {
    const ids = async (view) => (await csvIds(await call('GET', `/orders/admin/export?format=csv&view=${view}`))).sort();
    assert.deepEqual(await ids('all'), ['o-c-cust', 'o-c-shop', 'o-done', 'o-new', 'o-ret', 'o-ship']);
    assert.deepEqual(await ids('new'), ['o-new']);
    assert.deepEqual(await ids('active'), ['o-ship']);
    assert.deepEqual(await ids('delivered'), ['o-done', 'o-ret']);
    assert.deepEqual(await ids('cancelled'), ['o-c-cust', 'o-c-shop']);
    assert.deepEqual(await ids('returns'), ['o-ret']);
});

test('the file name says direct, all or website orders', async () => {
    const name = async (q) => (await call('GET', `/orders/admin/export?format=csv${q}`)).headers.get('content-disposition');
    assert.match(await name('&source=direct'), /chikit-orders-direct-orders-all-all-to-all\.csv/);
    assert.match(await name(''), /chikit-orders-all-orders-all-all-to-all\.csv/);
    assert.match(await name('&view=new&payment=cod'), /chikit-orders-all-orders-new-cash-on-delivery/);
});
