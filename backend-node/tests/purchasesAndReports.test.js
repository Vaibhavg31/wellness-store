// Run with: npm --prefix backend-node test   (no database needed)
// The Purchases and Reports routes, with the database and repositories replaced by small stand-ins.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/app.js';
import { getPool } from '../src/lib/db.js';
import { signToken } from '../src/lib/auth.js';
import { ProductRepository } from '../src/repositories/productRepository.js';
import { OrderRepository } from '../src/repositories/orderRepository.js';

const sql = [];
let costRow = null; // the row stock_costs holds for the line being bought
let purchaseRows = [];
const products = {
    p1: { id: 'p1', title: 'Ashwagandha', price: 275, stock: 10, variants: [], lowStockAlert: 5, isPublished: true },
    p2: { id: 'p2', title: 'Triphala', price: 0, stock: 0, isPublished: true, variants: [{ id: 'v1', label: 'Pack of 3', price: 700, stock: 4 }] },
};
ProductRepository.prototype.getById = async (id) => products[id] || null;
ProductRepository.prototype.getAdmin = async () => Object.values(products);
let listed = [];
OrderRepository.prototype.listAdminFiltered = async (filters) => { listed.push(filters); return []; };
getPool().query = async (text, params = []) => {
    sql.push({ text: String(text), params });
    const t = String(text);
    if (t.startsWith('SELECT avg_cost, last_cost FROM stock_costs')) return [costRow ? [costRow] : []];
    if (t.startsWith('SELECT product_id, variant_id, avg_cost')) return [costRow ? [{ product_id: 'p1', variant_id: '', ...costRow }] : []];
    if (t.startsWith('SELECT * FROM purchases WHERE id')) return [purchaseRows];
    if (t.startsWith('SELECT * FROM purchases WHERE purchased_on')) return [purchaseRows];
    return [[]];
};
const server = createApp().listen(0);
test.after(async () => { server.close(); await getPool().end(); });

const call = async (method, path, body, { admin = true, raw = false } = {}) => {
    const headers = { 'content-type': 'application/json' };
    if (admin) headers.authorization = `Bearer ${signToken({ role: 'admin' })}`;
    const res = await fetch(`http://127.0.0.1:${server.address().port}/api${path}`, { method, headers, body: body ? JSON.stringify(body) : undefined });
    if (raw) return res;
    return { status: res.status, body: await res.json() };
};

test('purchase routes and report routes need an admin', async () => {
    assert.equal((await call('GET', '/purchases/admin', null, { admin: false })).status, 401);
    assert.equal((await call('POST', '/purchases/admin/preview', {}, { admin: false })).status, 401);
    assert.equal((await call('GET', '/reports/admin/sales', null, { admin: false })).status, 401);
});

test('preview works out the cost of one bottle from a box and the new average', async () => {
    costRow = { avg_cost: 80, last_cost: 80 };
    const res = await call('POST', '/purchases/admin/preview', { productId: 'p1', mode: 'box', boxes: 2, unitsPerBox: 12, boxPrice: 1200, extraCost: '' });
    assert.equal(res.status, 200);
    assert.equal(res.body.quantity, 24);
    assert.equal(res.body.unitCost, 100);
    assert.equal(res.body.avgBefore, 80);
    // 10 bottles at 80 and 24 at 100
    assert.equal(res.body.avgAfter, 94.1176);
    assert.equal(res.body.stockAfter, 34);
    assert.equal(res.body.margin.profit, 175);
});

test('preview asks for a pack size when the product has sizes, and rejects bad numbers', async () => {
    costRow = null;
    const noSize = await call('POST', '/purchases/admin/preview', { productId: 'p2', mode: 'unit', quantity: 5, unitPrice: 10 });
    assert.equal(noSize.status, 400);
    const bad = await call('POST', '/purchases/admin/preview', { productId: 'p1', mode: 'box', boxes: 0, unitsPerBox: 12, boxPrice: 100 });
    assert.equal(bad.status, 400);
    assert.match(bad.body.error, /boxes/i);
    const missing = await call('POST', '/purchases/admin/preview', { productId: 'nope', mode: 'unit', quantity: 1, unitPrice: 1 });
    assert.equal(missing.status, 404);
});

test('saving a purchase adds the stock and keeps the new average cost', async () => {
    costRow = { avg_cost: 80, last_cost: 80 };
    purchaseRows = [{
        id: 'purchase-1', product_id: 'p1', variant_id: '', product_title: 'Ashwagandha', variant_label: '', supplier: 'Sharma', reference: 'B1', purchased_on: '2026-12-18',
        entry_mode: 'box', boxes: 2, units_per_box: 12, box_price: 1200, quantity: 24, goods_cost: 2400, extra_cost: 0, total_cost: 2400, unit_cost: 100, stock_before: 10,
        avg_cost_before: 80, avg_cost_after: 94.1176, added_to_stock: 1, note: '', created_at: new Date(),
    }];
    sql.length = 0;
    const res = await call('POST', '/purchases/admin', { productId: 'p1', mode: 'box', boxes: 2, unitsPerBox: 12, boxPrice: 1200, supplier: 'Sharma', reference: 'B1' });
    assert.equal(res.status, 201);
    const insert = sql.find((q) => q.text.includes('INSERT INTO purchases'));
    assert.ok(insert, 'purchase row inserted');
    const stock = sql.find((q) => q.text.startsWith('UPDATE products SET stock = stock + ?'));
    assert.deepEqual(stock.params.slice(0, 1), [24]);
    const costs = sql.find((q) => q.text.includes('INSERT INTO stock_costs'));
    assert.equal(costs.params[0], 'p1');
    assert.equal(costs.params[2], 94.1176);
    assert.equal(costs.params[3], 100);
});

test('a purchase that is not added to stock leaves the shelf and the average alone', async () => {
    costRow = { avg_cost: 80, last_cost: 80 };
    sql.length = 0;
    const res = await call('POST', '/purchases/admin', { productId: 'p1', mode: 'unit', quantity: 5, unitPrice: 200, addToStock: false });
    assert.equal(res.status, 201);
    assert.equal(sql.some((q) => /UPDATE products SET stock/.test(q.text)), false);
    const costs = sql.find((q) => q.text.includes('INSERT INTO stock_costs'));
    assert.equal(costs.params[2], 80);
});

test('a purchase cannot be dated in the future or saved with a bad pack', async () => {
    const future = await call('POST', '/purchases/admin', { productId: 'p1', mode: 'unit', quantity: 5, unitPrice: 10, purchasedOn: '2999-01-01' });
    assert.equal(future.status, 400);
    const noPack = await call('POST', '/purchases/admin', { productId: 'p2', variantId: 'zzz', mode: 'unit', quantity: 5, unitPrice: 10 });
    assert.equal(noPack.status, 400);
});

test('a report type that does not exist, or a bad format, is refused', async () => {
    assert.equal((await call('GET', '/reports/admin/profit')).status, 400);
    assert.equal((await call('GET', '/reports/admin/sales?format=xls')).status, 400);
});

test('the sales report asks for the dates and filters it was given', async () => {
    listed = [];
    const res = await call('GET', '/reports/admin/sales?from=2026-12-01&to=2026-12-18&group=week&source=direct&payment=cod');
    assert.equal(res.status, 200);
    assert.equal(res.body.type, 'sales');
    assert.equal(res.body.range.group, 'week');
    assert.equal(listed[0].source, 'direct');
    assert.equal(listed[0].payment, 'cod');
    assert.equal(listed[0].from, '2026-12-01');
    assert.match(res.body.subtitle, /Direct orders only/);
    // a made-up filter value is ignored, not passed on
    listed = [];
    await call('GET', '/reports/admin/orders?source=evil&payment=x');
    assert.equal(listed[0].source, '');
    assert.equal(listed[0].payment, '');
});

test('report downloads come as a spreadsheet and a PDF with the filters in the file name', async () => {
    const csv = await call('GET', '/reports/admin/orders?from=2026-12-01&to=2026-12-18&source=website&format=csv', null, { raw: true });
    assert.equal(csv.status, 200);
    assert.match(csv.headers.get('content-type'), /text\/csv/);
    assert.match(csv.headers.get('content-disposition'), /chikit-orders-report-website-orders-2026-12-01-to-2026-12-18-by-day\.csv/);
    const text = await csv.text();
    assert.match(text, /Order report/);
    assert.match(text, /Orders placed/);
    const pdf = await call('GET', '/reports/admin/stock?format=pdf', null, { raw: true });
    assert.equal(pdf.status, 200);
    assert.match(pdf.headers.get('content-type'), /application\/pdf/);
    const bytes = Buffer.from(await pdf.arrayBuffer());
    assert.equal(bytes.slice(0, 5).toString(), '%PDF-');
});

test('the stock report uses each product\'s own alert level', async () => {
    products.p1.stock = 8;
    products.p1.lowStockAlert = 10;
    const res = await call('GET', '/reports/admin/stock');
    assert.equal(res.status, 200);
    const row = res.body.sections[0].rows.find((r) => r[0] === 'Ashwagandha');
    assert.equal(row[3], 'Low');
});
