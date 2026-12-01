// Run with: npm --prefix backend-node test   (no database: the catalogue is stood in for here)
// What a bag may contain, checked through the same route the checkout uses for its prices. Expected figures are worked
// out by hand in each test, not by calling the shop's own pricing functions.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/app.js';
import { getPool } from '../src/lib/db.js';
import { ProductRepository } from '../src/repositories/productRepository.js';
import { BundleRepository } from '../src/repositories/bundleRepository.js';
import { OfferRepository } from '../src/repositories/offerRepository.js';
import { SettingsRepository } from '../src/repositories/settingsRepository.js';

const product = (id, price, extra = {}) => ({ id, title: id.toUpperCase(), price, originalPrice: price, stock: 50, images: [], hasVariants: false, variants: [], isPublished: true, clubEligible: true, memberPrice: null, ...extra });
const catalogue = new Map([
    product('a', 600), product('b', 400), product('c', 500), product('rare', 300, { stock: 6 }), product('hidden', 900, { isPublished: false }),
    product('sized', 700, { hasVariants: true, variants: [{ id: 'v1', label: 'Small', price: 700, stock: 4, isDefault: true }] }),
].map((p) => [p.id, p]));

ProductRepository.prototype.getPublicById = async (id) => { const p = catalogue.get(id); return p && p.isPublished ? p : null; };
ProductRepository.prototype.getById = async (id) => catalogue.get(id) ?? null;
ProductRepository.prototype.getVariant = async (id, variantId) => catalogue.get(id)?.variants.find((v) => v.id === variantId) ?? null;
SettingsRepository.prototype.get = async () => ({ delivery: { fee: 49, freeThreshold: 999 }, extras: { club: { enabled: true, discountPercent: 10 } } });
const bogo = { id: 'bogo', kind: 'bogo', title: 'Buy 1 Get 1', allProducts: true, productIds: [] };
OfferRepository.prototype.getByIdLive = async (id) => (id === 'bogo' ? bogo : null);

// Bundle rows as the database holds them: kit = A + B + C at 15% off; pair = A + HIDDEN at 500 off.
const bundleRows = {
    kit: { id: 'kit', title: 'Daily Kit', discount_type: 'percent', discount_value: 15, is_published: 1 },
    pair: { id: 'pair', title: 'Half Gone', discount_type: 'flat', discount_value: 500, is_published: 1 },
    trio: { id: 'trio', title: 'One Missing', discount_type: 'flat', discount_value: 500, is_published: 1 },
};
const bundleItems = { kit: ['a', 'b', 'c'], pair: ['a', 'hidden'], trio: ['a', 'b', 'hidden'] };
getPool().query = async (sql, params = []) => {
    if (sql.startsWith('SELECT * FROM bundle_items')) return [bundleItems[params[0]].map((id) => ({ product_id: id, quantity: 1 }))];
    if (sql.startsWith('SELECT * FROM bundles WHERE id')) return [bundleRows[params[0]] ? [bundleRows[params[0]]] : []];
    if (sql.startsWith('SELECT * FROM bundles WHERE is_published')) return [Object.values(bundleRows)];
    if (sql.startsWith('SELECT `count`')) return [[]];
    return [{ affectedRows: 1 }];
};

const server = createApp().listen(0);
const quote = async (items) => {
    const res = await fetch(`http://127.0.0.1:${server.address().port}/api/orders/quote`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ items }) });
    return { status: res.status, body: await res.json() };
};
test.after(async () => { server.close(); await getPool().end(); });

const kit = (...ids) => ids.map((productId) => ({ productId, bundleId: 'kit', quantity: 1 }));
const refused = async (items, message) => {
    const r = await quote(items);
    assert.equal(r.status, 400, JSON.stringify(r.body));
    assert.match(r.body.error, message);
};

test('the whole bundle costs the bundle price: 1500 less 15% = 1275, free delivery', async () => {
    const r = await quote(kit('a', 'b', 'c'));
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.subtotal, 1275);
    assert.equal(r.body.deliveryFee, 0);
    assert.equal(r.body.total, 1275);
});

test('a bundle price is never given for part of the bundle', async () => {
    await refused(kit('a'), /whole "Daily Kit" bundle/);
    await refused(kit('a', 'b'), /whole "Daily Kit" bundle/);
});

test('the same bundle product repeated does not stand in for the missing ones', async () => {
    await refused(kit('a', 'a', 'a'), /whole "Daily Kit" bundle/);
    await refused([...kit('a', 'b', 'c'), ...kit('a')], /whole "Daily Kit" bundle/);
});

test('a bundle with a product the shop has hidden is not sold', async () => {
    await refused([{ productId: 'a', bundleId: 'pair', quantity: 1 }], /no longer available/);
    await refused([{ productId: 'a', bundleId: 'trio', quantity: 1 }, { productId: 'b', bundleId: 'trio', quantity: 1 }], /no longer available/);
    const shown = await new BundleRepository().getPublished();
    assert.deepEqual(shown.map((b) => b.id), ['kit']);
});

test('no more than 9 of one item, however the lines are split', async () => {
    await refused([{ productId: 'a', quantity: 9 }, { productId: 'a', quantity: 1 }], /up to 9/);
    await refused(Array(12).fill({ productId: 'a', quantity: 9 }), /up to 9/);
    await refused(Array(3).fill({ productId: 'a', offerId: 'bogo', quantity: 8 }), /up to 9/);
    const ok = await quote([{ productId: 'a', quantity: 4 }, { productId: 'a', quantity: 5 }]);
    assert.equal(ok.status, 200);
    assert.equal(ok.body.subtotal, 5400);
});

test('a plain line and a Buy 1 Get 1 line of one item are counted separately: 2 x 600 + one pair (600) = 1800', async () => {
    const r = await quote([{ productId: 'a', quantity: 2 }, { productId: 'a', offerId: 'bogo', quantity: 2 }]);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.total, 1800);
});

test('lines that share one shelf are checked against it together', async () => {
    await refused([{ productId: 'rare', quantity: 4 }, { productId: 'rare', offerId: 'bogo', quantity: 4 }], /Only 6 left for "RARE"/);
    await refused([{ productId: 'sized', variantId: 'v1', quantity: 3 }, { productId: 'sized', variantId: 'v1', quantity: 2 }], /Only 4 left for "SIZED · Small"/);
    const ok = await quote([{ productId: 'rare', quantity: 2 }, { productId: 'rare', offerId: 'bogo', quantity: 4 }]);
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
});

test('a product that has gone is named the way the bag named it, without internal ids', async () => {
    await refused([{ productId: 'hidden', title: 'Rose Water', quantity: 1 }], /^"Rose Water" is no longer available/);
    const r = await quote([{ productId: 'prod-internal-123', quantity: 1 }]);
    assert.match(r.body.error, /^An item in your bag is no longer available/);
    assert.doesNotMatch(r.body.error, /prod-internal/);
});

test('a bag with an absurd number of lines is refused', async () => {
    await refused(Array(101).fill({ productId: 'a', quantity: 1 }), /too many items/);
});
