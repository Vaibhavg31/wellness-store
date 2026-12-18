import test from 'node:test';
import assert from 'node:assert/strict';
import { purchaseFigures, marginOf } from '../src/lib/purchaseMath.js';

test('one box of 20 bottles: the box price is divided by 20', () => {
    const f = purchaseFigures({ mode: 'box', boxes: 1, unitsPerBox: 20, boxPrice: 2000, stockBefore: 0, avgBefore: 0 });
    assert.equal(f.quantity, 20);
    assert.equal(f.totalCost, 2000);
    assert.equal(f.unitCost, 100);
    assert.equal(f.avgAfter, 100);
    assert.equal(f.stockAfter, 20);
});

test('several boxes and an extra cost are spread over every bottle', () => {
    const f = purchaseFigures({ mode: 'box', boxes: 3, unitsPerBox: 12, boxPrice: 1200, extraCost: 360, stockBefore: 0, avgBefore: 0 });
    assert.equal(f.quantity, 36);
    assert.equal(f.goodsCost, 3600);
    assert.equal(f.totalCost, 3960);
    assert.equal(f.unitCost, 110);
});

test('new stock at a new price: the old and the new cost are averaged by bottles', () => {
    // 10 bottles on the shelf at 100, 30 new at 120 -> (1000 + 3600) / 40 = 115
    const f = purchaseFigures({ mode: 'unit', quantity: 30, unitPrice: 120, stockBefore: 10, avgBefore: 100 });
    assert.equal(f.unitCost, 120);
    assert.equal(f.avgAfter, 115);
    assert.equal(f.stockAfter, 40);
});

test('stock with no known cost takes the cost of the new purchase', () => {
    const f = purchaseFigures({ mode: 'unit', quantity: 10, unitPrice: 80, stockBefore: 25, avgBefore: 0 });
    assert.equal(f.avgAfter, 80);
});

test('a purchase that is only recorded does not touch stock or the average', () => {
    const f = purchaseFigures({ mode: 'unit', quantity: 10, unitPrice: 80, stockBefore: 5, avgBefore: 60, addToStock: false });
    assert.equal(f.stockAfter, 5);
    assert.equal(f.avgAfter, 60);
    assert.equal(f.unitCost, 80);
});

test('uneven division keeps four decimals for the cost of one bottle', () => {
    const f = purchaseFigures({ mode: 'box', boxes: 1, unitsPerBox: 7, boxPrice: 1000, stockBefore: 0, avgBefore: 0 });
    assert.equal(f.unitCost, 142.8571);
});

test('bad numbers are refused with a plain sentence', () => {
    assert.throws(() => purchaseFigures({ mode: 'box', boxes: 0, unitsPerBox: 20, boxPrice: 100 }), /Number of boxes/);
    assert.throws(() => purchaseFigures({ mode: 'box', boxes: 1, unitsPerBox: 1.5, boxPrice: 100 }), /Bottles in one box/);
    assert.throws(() => purchaseFigures({ mode: 'box', boxes: 1, unitsPerBox: 20, boxPrice: -5 }), /Price of one box/);
    assert.throws(() => purchaseFigures({ mode: 'unit', quantity: 5, unitPrice: '' }), /Price of one bottle/);
    assert.throws(() => purchaseFigures({ mode: 'unit', quantity: 5, unitPrice: 10, extraCost: -1 }), /Extra cost/);
});

test('margin of a bottle at its selling price', () => {
    assert.deepEqual(marginOf(499, 115), { profit: 384, percent: 77, known: true });
    assert.deepEqual(marginOf(499, 0), { profit: 0, percent: 0, known: false });
});

test('a blank extra cost box counts as no extra cost', () => {
    const f = purchaseFigures({ mode: 'box', boxes: 1, unitsPerBox: 12, boxPrice: 1200, extraCost: '', stockBefore: 0, avgBefore: 0 });
    assert.equal(f.extraCost, 0);
    assert.equal(f.unitCost, 100);
});
