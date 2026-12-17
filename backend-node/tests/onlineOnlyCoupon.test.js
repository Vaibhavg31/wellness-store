import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CouponService, ONLINE_ONLY } from '../src/services/couponService.js';

/** A service with no database behind it: only the payment rule is looked at. */
function service() {
    const svc = Object.create(CouponService.prototype);
    svc.users = { getById: async () => null };
    svc.orders = { countEarlierOrders: async () => 0, countNonCancelledOrders: async () => 0, countUsagesOfCouponByUser: async () => 0 };
    return svc;
}
const base = { code: 'ONLINE10', isEnabled: true, type: 'percent', value: 10, audience: 'everyone', minOrderAmount: 0, maxUses: 0, maxUsesPerUser: 0, usageCount: 0 };

test('online-only coupon: refused when the order is paid in cash, accepted online or before a method is chosen', async () => {
    const svc = service();
    const coupon = { ...base, onlineOnly: true };
    assert.equal(await svc.eligibilityError(coupon, 1000, 'u1', 1000, { payment: 'cod' }), ONLINE_ONLY);
    assert.equal(await svc.eligibilityError(coupon, 1000, 'u1', 1000, { payment: 'razorpay' }), null);
    assert.equal(await svc.eligibilityError(coupon, 1000, 'u1', 1000, {}), null);
});

test('an ordinary coupon never mentions the payment method', async () => {
    const svc = service();
    assert.equal(await svc.eligibilityError(base, 1000, 'u1', 1000, { payment: 'cod' }), null);
});

test('the public shape says when a coupon is for online payment only', () => {
    const svc = service();
    assert.equal(svc.publicCouponShape({ ...base, onlineOnly: true }).onlineOnly, true);
    assert.equal(svc.publicListShape(base).onlineOnly, false);
});
