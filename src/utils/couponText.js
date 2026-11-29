/**
 * A coupon in plain words, for the admin: what the customer gets, the rules, whether it is working right now and an example.
 * The example's arithmetic mirrors CouponService on the server (whole rupees, cap applied).
 */
import { formatPrice } from './formatPrice.js';

export function couponHeadline(c) {
    if (c.type === 'free_delivery') return 'Free delivery';
    const value = Number(c.value) || 0;
    if (c.type === 'flat') return `${formatPrice(value)} off`;
    return `${value}% off${Number(c.maxDiscount) > 0 ? `, up to ${formatPrice(c.maxDiscount)}` : ''}`;
}

const day = (value) => new Date(value).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });

/** The conditions, one short line each. */
export function couponRules(c) {
    const rules = [];
    if (Number(c.minOrderAmount) > 0) rules.push(`Bag of ${formatPrice(c.minOrderAmount)} or more`);
    if (c.audience === 'new_customers') rules.push('First order only');
    if (c.audience === 'returning_customers') rules.push(Number(c.minPreviousOrders) > 1 ? `After ${c.minPreviousOrders} orders` : 'Returning customers only');
    if (Number(c.maxUsesPerUser) > 0) rules.push(Number(c.maxUsesPerUser) === 1 ? 'Once per customer' : `${c.maxUsesPerUser} times per customer`);
    if (Number(c.maxUses) > 0) rules.push(`${c.maxUses} uses in total`);
    if (c.startsAt) rules.push(`From ${day(c.startsAt)}`);
    if (c.expiresAt) rules.push(`Until ${day(c.expiresAt)}`);
    return rules;
}

/** Whether customers can use it right now: { key, label }. */
export function couponStatus(c, now = Date.now()) {
    if (!c.isEnabled) return { key: 'off', label: 'Switched off' };
    if (c.expiresAt && new Date(c.expiresAt).getTime() < now) return { key: 'ended', label: 'Ended' };
    if (Number(c.maxUses) > 0 && Number(c.usageCount || 0) >= Number(c.maxUses)) return { key: 'used', label: 'Used up' };
    if (c.startsAt && new Date(c.startsAt).getTime() > now) return { key: 'scheduled', label: 'Starts later' };
    return { key: 'live', label: 'Working now' };
}

/** What the coupon takes off a bag of regular-priced products worth `bag`. */
export function couponSaving(c, bag) {
    if (c.type === 'flat') return Math.min(Math.round(Number(c.value) || 0), bag);
    if (c.type !== 'percent') return 0;
    let saving = Math.round((bag * (Number(c.value) || 0)) / 100);
    if (Number(c.maxDiscount) > 0) saving = Math.min(saving, Math.floor(Number(c.maxDiscount)));
    return Math.min(saving, bag);
}

export function couponExample(c, delivery = { fee: 0, freeThreshold: 0 }) {
    const bag = Math.max(1000, Math.ceil((Number(c.minOrderAmount) || 0) / 500) * 500);
    const fee = bag >= Number(delivery.freeThreshold) ? 0 : Number(delivery.fee) || 0;
    if (c.type === 'free_delivery') {
        if (!(Number(delivery.fee) > 0) || !(Number(delivery.freeThreshold) > 0)) return 'Delivery is already free on every order.';
        const small = Math.max(1, Number(c.minOrderAmount) || 500);
        return small >= Number(delivery.freeThreshold) ? `Delivery is already free from ${formatPrice(delivery.freeThreshold)}.` : `Example: on a ${formatPrice(small)} bag the customer pays no delivery (saves ${formatPrice(delivery.fee)}).`;
    }
    const saving = couponSaving(c, bag);
    if (saving <= 0) return '';
    return `Example: on a ${formatPrice(bag)} bag the customer saves ${formatPrice(saving)} and pays ${formatPrice(bag - saving + fee)}${fee ? ` (with ${formatPrice(fee)} delivery)` : ''}.`;
}

/** A saved time (UTC) as the value of a date-and-time box, in this computer's time zone. */
export function toLocalInput(value) {
    if (!value) return '';
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return '';
    return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}
