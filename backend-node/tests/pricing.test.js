import { test } from 'node:test';
import assert from 'node:assert/strict';
import { round2, bogoUnitPrice, mixBoxPricing, bundleUnitPrices } from '../src/lib/pricing.js';
import { BundleRepository } from '../src/repositories/bundleRepository.js';
import { CouponService } from '../src/services/couponService.js';
import * as storefront from '../../src/utils/pricing.js';

const isWhole = (n) => Number.isInteger(n);
const sum = (list) => round2(list.reduce((a, b) => a + b, 0));
/** The same pseudo-random bags every run. */
let seed = 7;
const rand = (min, max) => { seed = (seed * 48271) % 2147483647; return min + (seed % (max - min + 1)); };

test('Buy 1 Get 1: a pair costs exactly one unit, even for an odd price', () => {
    for (const price of [349, 499, 1, 1899, 2]) assert.equal(round2(bogoUnitPrice(price) * 2), price);
});

test('Pick & Mix: whole-rupee lines that add up to exactly the box price; the storefront gets the same answer', () => {
    for (let i = 0; i < 2000; i += 1) {
        const list = Array.from({ length: rand(2, 6) }, () => rand(99, 2499));
        const members = list.map((p) => (rand(0, 1) ? Math.round(p * 0.9) : null));
        const box = rand(199, 2999);
        const member = rand(0, 1) === 1;
        const server = mixBoxPricing(list, members, box, member);
        assert.ok(server.units.every(isWhole), `paise in ${list} for ${box}: ${server.units}`);
        assert.ok(server.units.every((u) => u >= 0));
        const expected = member && server.byClub ? server.clubTotal : Math.min(box, sum(list));
        assert.equal(sum(server.units), expected, `lines of ${list} for ${box}`);
        assert.deepEqual(storefront.mixBoxPricing(list, members, box, member), server);
    }
});

test('Bundles: the saving is whole rupees and quantity x unit price is exactly the bundle price', () => {
    for (let i = 0; i < 2000; i += 1) {
        const lines = Array.from({ length: rand(2, 5) }, (_, k) => ({ price: rand(99, 2499), quantity: k === 0 ? 1 : rand(1, 3) }));
        const subtotal = lines.reduce((t, l) => t + l.price * l.quantity, 0);
        const flat = rand(0, 1) === 1;
        const pricing = BundleRepository.computePricing(subtotal, flat ? 'flat' : 'percent', flat ? rand(10, 500) : rand(1, 60));
        assert.ok(isWhole(pricing.bundlePrice) && isWhole(pricing.discountAmount));
        assert.equal(pricing.bundlePrice + pricing.discountAmount, subtotal);
        const units = bundleUnitPrices(lines, pricing.bundlePrice);
        assert.equal(sum(units.map((u, k) => round2(u * lines[k].quantity))), pricing.bundlePrice, `bundle ${JSON.stringify(lines)}`);
        assert.ok(units.every(isWhole), `paise: ${units}`); // a single-unit line is there to take the difference
        assert.deepEqual(storefront.bundleUnitPrices(lines, pricing.bundlePrice), units);
    }
});

test('Coupons: whole rupees off, never more than the cap or the eligible part, and the total adds up', async () => {
    const svc = Object.create(CouponService.prototype);
    svc.deliverySettings = async () => ({ fee: 49, freeThreshold: 999 });
    assert.equal((await svc.calculateBreakdown(545, { type: 'percent', value: 10 })).discountAmount, 55);
    assert.equal((await svc.calculateBreakdown(545, { type: 'percent', value: 10 })).total, 539);
    for (let i = 0; i < 2000; i += 1) {
        const subtotal = rand(100, 6000);
        const eligible = rand(0, subtotal);
        const coupon = rand(0, 2) === 0 ? { type: 'flat', value: rand(10, 900) } : rand(0, 1) ? { type: 'free_delivery' } : { type: 'percent', value: rand(1, 90), maxDiscount: rand(0, 1) ? rand(50, 500) : 0 };
        const b = await svc.calculateBreakdown(subtotal, coupon, eligible);
        assert.ok(isWhole(b.discountAmount) && isWhole(b.total), JSON.stringify(b));
        assert.ok(b.discountAmount >= 0 && b.discountAmount <= eligible);
        if (coupon.maxDiscount) assert.ok(b.discountAmount <= coupon.maxDiscount);
        assert.equal(b.total, subtotal - b.discountAmount + b.deliveryFee);
        assert.equal(b.deliveryFee, subtotal >= 999 || coupon.type === 'free_delivery' ? 0 : 49);
    }
});
