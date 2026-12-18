import test from 'node:test';
import assert from 'node:assert/strict';
import { salesReport, ordersReport, purchasesReport, stockReport, REPORT_TYPES } from '../src/lib/reportBuilders.js';

const range = { from: '2026-12-01', to: '2026-12-07', group: 'day' };
const costs = { 'p1|': { avgCost: 100, lastCost: 110 } };

const order = (over) => ({
    id: 'o', createdAt: '2026-12-02T06:00:00Z', status: 'delivered', payment: 'cod', orderSource: 'website', total: 600, discountAmount: 0, deliveryFee: 0, codFee: 50,
    items: [{ productId: 'p1', variantId: '', title: 'Ashwagandha', price: 275, quantity: 2 }], shipping: { name: 'A', city: 'Pune' }, ...over,
});
const section = (report, key) => report.sections.find((s) => s.key === key);

test('sales report counts only orders that count as sales', () => {
    const r = salesReport({
        range, costs,
        orders: [
            order({ id: 'a' }),
            order({ id: 'b', status: 'cancelled' }),
            order({ id: 'c', status: 'returned' }),
            order({ id: 'd', payment: 'razorpay', paymentStatus: 'created' }),
            order({ id: 'e', payment: 'razorpay', paymentStatus: 'paid', orderSource: 'direct', total: 300, items: [{ productId: 'p1', variantId: '', title: 'Ashwagandha', price: 150, quantity: 2 }] }),
        ],
    });
    assert.equal(r.cards[0].value, 900);
    assert.equal(r.cards[1].value, 2);
    assert.equal(r.cards[2].value, 4);
    assert.equal(r.cards[3].value, 450);
    const total = section(r, 'periods').totals;
    assert.equal(total[1], 2);
    assert.equal(total[7], 900);
    assert.equal(section(r, 'periods').rows.length, 7);
    assert.equal(section(r, 'source').rows.length, 2);
});

test('sales report spreads a coupon over the lines and works out profit from the average cost', () => {
    const r = salesReport({
        range, costs,
        orders: [order({ discountAmount: 55, total: 545, items: [{ productId: 'p1', variantId: '', title: 'Ashwagandha', price: 275, quantity: 2 }] })],
    });
    const row = section(r, 'products').rows[0];
    assert.equal(row[1], 2);
    assert.equal(row[2], 550);
    assert.equal(row[3], 495);
    assert.equal(row[4], 100);
    assert.equal(row[5], 295);
    assert.equal(row[6], 59.6);
    assert.equal(r.cards[5].value, 295);
});

test('sales report leaves profit blank when the cost is not known', () => {
    const r = salesReport({ range, costs: {}, orders: [order({})] });
    const row = section(r, 'products').rows[0];
    assert.equal(row[4], null);
    assert.equal(row[5], null);
    assert.equal(r.cards[5].value, 0);
});

test('sales report puts a late-night India order on the India day', () => {
    // 2026-12-01 20:00 UTC is 2026-12-02 01:30 in India
    const r = salesReport({ range, costs, orders: [order({ createdAt: '2026-12-01T20:00:00Z' })] });
    const rows = section(r, 'periods').rows;
    assert.equal(rows[0][1], 0);
    assert.equal(rows[1][1], 1);
});

test('sales report with no orders is all zeros, not an error', () => {
    const r = salesReport({ range, costs, orders: [] });
    assert.equal(r.cards[0].value, 0);
    assert.equal(r.cards[3].value, 0);
    assert.equal(section(r, 'products').rows.length, 0);
});

test('order report tallies status, who cancelled and why', () => {
    const r = ordersReport({
        range,
        orders: [
            order({ id: 'a', status: 'placed' }),
            order({ id: 'b', status: 'delivered' }),
            order({ id: 'c', status: 'cancelled', cancelledBy: 'customer', cancelReason: 'Changed my mind' }),
            order({ id: 'd', status: 'cancelled', cancelledBy: 'admin', cancelReason: 'Out of stock' }),
            order({ id: 'e', status: 'cancelled', cancelledBy: 'admin', cancelReason: 'Out of stock' }),
            order({ id: 'f', status: 'shipped' }),
        ],
    });
    assert.equal(r.cards[0].value, 6);
    assert.equal(r.cards[1].value, 1);
    assert.equal(r.cards[2].value, 2);
    assert.equal(r.cards[3].value, 3);
    assert.match(r.cards[3].hint, /1 by customers, 2 by the shop, 0 by the system/);
    const why = section(r, 'cancelled').rows;
    assert.deepEqual(why.find((x) => x[1] === 'Out of stock'), ['Shop (admin)', 'Out of stock', 2]);
    assert.deepEqual(why.find((x) => x[1] === 'Changed my mind'), ['Customer', 'Changed my mind', 1]);
    assert.equal(section(r, 'detail').rows.length, 6);
    assert.equal(section(r, 'detail').rows.find((x) => x[0] === 'c')[9], 'Customer');
});

test('purchase report adds up spend, bottles and cost per bottle', () => {
    const base = { productId: 'p1', productTitle: 'Ashwagandha', variantLabel: '', supplier: 'Sharma', reference: 'B1', mode: 'box', boxes: 2, unitsPerBox: 12, boxPrice: 1200, extraCost: 0, avgCostAfter: 100 };
    const r = purchasesReport({
        range,
        purchases: [
            { ...base, purchasedOn: '2026-12-02', quantity: 24, totalCost: 2400, unitCost: 100 },
            { ...base, purchasedOn: '2026-12-05', quantity: 24, totalCost: 2640, unitCost: 110, avgCostAfter: 105, boxPrice: 1320 },
        ],
    });
    assert.equal(r.cards[0].value, 5040);
    assert.equal(r.cards[2].value, 48);
    assert.equal(r.cards[3].value, 105);
    const prod = section(r, 'products').rows[0];
    assert.deepEqual(prod, ['Ashwagandha', 48, 5040, 105, 110]);
    assert.equal(section(r, 'detail').rows.length, 2);
    assert.equal(section(r, 'suppliers').rows[0][0], 'Sharma');
});

test('stock report uses each product\'s own alert level', () => {
    const r = stockReport({
        costs,
        products: [
            { id: 'p1', title: 'Ashwagandha', stock: 8, price: 275, lowStockAlert: 10, isPublished: true },
            { id: 'p2', title: 'Triphala', stock: 8, price: 200, lowStockAlert: null, isPublished: true },
            { id: 'p3', title: 'Neem', stock: 0, price: 150, isPublished: true },
            { id: 'p4', title: 'Pack', stock: 0, price: 0, isPublished: true, variants: [{ id: 'v1', label: 'Pack of 3', stock: 3, price: 700 }] },
        ],
    });
    const rows = section(r, 'stock').rows;
    const by = (name) => rows.find((x) => x[0] === name);
    assert.equal(by('Ashwagandha')[3], 'Low');
    assert.equal(by('Triphala')[3], 'Fine');
    assert.equal(by('Neem')[3], 'Sold out');
    assert.equal(by('Pack · Pack of 3')[3], 'Low');
    assert.equal(by('Ashwagandha')[7], 63.6);
    assert.equal(by('Ashwagandha')[8], 800);
    assert.equal(r.cards[2].value, 2);
    assert.equal(r.cards[3].value, 1);
    assert.equal(r.cards[1].value, 800);
});

test('every report type is listed', () => {
    assert.deepEqual(REPORT_TYPES, ['sales', 'orders', 'purchases', 'stock']);
});
