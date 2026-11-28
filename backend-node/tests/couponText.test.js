import { test } from 'node:test';
import assert from 'node:assert/strict';
import { couponExample, couponHeadline, couponRules, couponSaving, couponStatus, toLocalInput } from '../../src/utils/couponText.js';
import { CouponService } from '../src/services/couponService.js';

const welcome = { type: 'percent', value: 10, maxDiscount: 150, minOrderAmount: 499, audience: 'new_customers', maxUsesPerUser: 1, isEnabled: true };

test('the coupon preview says what the customer gets, in words', () => {
    assert.equal(couponHeadline(welcome), '10% off, up to ₹150');
    assert.deepEqual(couponRules(welcome), ['Bag of ₹499 or more', 'First order only', 'Once per customer']);
    assert.equal(couponExample(welcome, { fee: 49, freeThreshold: 999 }), 'Example: on a ₹1,000 bag the customer saves ₹100 and pays ₹900.');
    assert.equal(couponHeadline({ type: 'flat', value: 100 }), '₹100 off');
    assert.equal(couponHeadline({ type: 'free_delivery' }), 'Free delivery');
});

test('the preview saving is the same figure the server takes off', async () => {
    const svc = Object.create(CouponService.prototype);
    svc.deliverySettings = async () => ({ fee: 49, freeThreshold: 999 });
    for (const bag of [100, 499, 545, 1000, 1999, 5005]) {
        for (const coupon of [welcome, { type: 'percent', value: 12.5 }, { type: 'flat', value: 100 }, { type: 'free_delivery' }]) {
            assert.equal(couponSaving(coupon, bag), (await svc.calculateBreakdown(bag, coupon, bag)).discountAmount, `${JSON.stringify(coupon)} on ${bag}`);
        }
    }
});

test('status: off, ended, used up, starting later, working now', () => {
    const now = Date.parse('2026-11-28T12:00:00Z');
    assert.equal(couponStatus({ isEnabled: false }, now).key, 'off');
    assert.equal(couponStatus({ isEnabled: true, expiresAt: '2026-11-27T00:00:00Z' }, now).key, 'ended');
    assert.equal(couponStatus({ isEnabled: true, maxUses: 3, usageCount: 3 }, now).key, 'used');
    assert.equal(couponStatus({ isEnabled: true, startsAt: '2026-12-01T00:00:00Z' }, now).key, 'scheduled');
    assert.equal(couponStatus({ isEnabled: true }, now).key, 'live');
});

test('a saved time shows in the date box as the same moment (it used to move earlier on every save)', () => {
    const saved = '2026-12-01T10:30:00.000Z';
    assert.equal(new Date(toLocalInput(saved)).toISOString(), saved);
});
