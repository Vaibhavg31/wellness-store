// Run with: npm --prefix backend-node test   (no database needed)
// What the shop may save for a product's price: never above the MRP, and the "% off" always worked out from the two.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/app.js';
import { getPool } from '../src/lib/db.js';
import { signToken } from '../src/lib/auth.js';
import { ProductRepository } from '../src/repositories/productRepository.js';

const saved = [];
const existing = { id: 'p1', title: 'Juice', price: 400, originalPrice: 500, isPublished: true, variants: [] };
ProductRepository.prototype.getById = async (id) => (id === 'p1' ? existing : null);
ProductRepository.prototype.create = async (data) => { saved.push(data); return data; };
ProductRepository.prototype.update = async (id, changes) => { saved.push(changes); return { ...existing, ...changes }; };
getPool().query = async () => [[]];
const server = createApp().listen(0);
test.after(async () => { server.close(); await getPool().end(); });
const call = async (method, path, body) => {
    const res = await fetch(`http://127.0.0.1:${server.address().port}/api${path}`, { method, headers: { 'content-type': 'application/json', authorization: `Bearer ${signToken({ role: 'admin' })}` }, body: JSON.stringify(body) });
    return { status: res.status, body: await res.json() };
};
const product = (more = {}) => ({ title: 'Tablets', price: 450, originalPrice: 600, category: 'immunity', description: 'Daily tablets', stock: 5, images: ['/catalog/products/triphala-1.webp'], ...more });

test('a new product cannot be priced above its MRP, in the base price or in a pack size', async () => {
    for (const body of [product({ price: 700 }), product({ variants: [{ label: 'Small', price: 450, originalPrice: 600, stock: 1 }, { label: 'Big', price: 900, originalPrice: 800, stock: 1 }] })]) {
        const r = await call('POST', '/products', body);
        assert.equal(r.status, 400, JSON.stringify(r.body));
        assert.match(r.body.error, /higher than (its|the) MRP/i);
    }
    assert.equal(saved.length, 0);
});

test('price equal to the MRP, or a pack with no MRP given, is fine', async () => {
    saved.length = 0;
    assert.equal((await call('POST', '/products', product({ price: 600 }))).status, 201);
    assert.equal((await call('POST', '/products', product({ variants: [{ label: 'Small', price: 450, stock: 1 }, { label: 'Big', price: 800, originalPrice: '', stock: 1 }] }))).status, 201);
    assert.equal(saved.length, 2);
});

test('editing one price is checked against the other saved one', async () => {
    saved.length = 0;
    assert.equal((await call('PUT', '/products/p1', { price: 501 })).status, 400);
    assert.equal((await call('PUT', '/products/p1', { originalPrice: 399 })).status, 400);
    assert.equal((await call('PUT', '/products/p1', { price: 500 })).status, 200);
    assert.equal((await call('PUT', '/products/p1', { isPublished: false })).status, 200);
    assert.equal(saved.length, 2);
});

test('the "% off" comes from the prices, whatever is sent: 450 on 600 is 25%', async () => {
    saved.length = 0;
    await call('POST', '/products', product({ discount: 90 }));
    assert.equal(saved.at(-1).discount, 25);
    await call('PUT', '/products/p1', { price: 250, discount: 99 }); // 250 on 500
    assert.equal(saved.at(-1).discount, 50);
});
