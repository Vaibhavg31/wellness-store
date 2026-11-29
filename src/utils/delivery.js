import { formatPrice } from './formatPrice.js';

const DAY = 24 * 60 * 60 * 1000;
const fmt = (date) => date.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' });

/**
 * "Tue 13 Oct to Fri 16 Oct" for an order placed on `from`, or null when the admin hasn't set an estimate
 * (maxDays = 0). One date is shown when the fastest and slowest estimates are equal.
 */
export function deliveryWindow(delivery, from = new Date()) {
    const max = Number(delivery?.maxDays) || 0;
    if (max <= 0) return null;
    const min = Math.min(Number(delivery?.minDays) || max, max);
    const start = fmt(new Date(from.getTime() + min * DAY));
    const end = fmt(new Date(from.getTime() + max * DAY));
    return start === end ? start : `${start} to ${end}`;
}

/**
 * The delivery charge rule in words, the same rule the server charges by: an order below the free-delivery amount pays the
 * fee, an order of that amount or more pays nothing. A fee or amount of 0 means nobody pays delivery.
 */
export function deliveryRule(delivery) {
    const fee = Math.max(0, Number(delivery?.fee) || 0);
    const threshold = Math.max(0, Number(delivery?.freeThreshold) || 0);
    const alwaysFree = fee === 0 || threshold === 0;
    return {
        fee,
        threshold,
        alwaysFree,
        short: alwaysFree ? 'Free delivery on every order' : `Free delivery on orders of ${formatPrice(threshold)} or more`,
        sentence: alwaysFree
            ? 'Delivery is free on every order.'
            : `Orders below ${formatPrice(threshold)} pay ${formatPrice(fee)} for delivery. Orders of ${formatPrice(threshold)} or more are delivered free.`,
    };
}
