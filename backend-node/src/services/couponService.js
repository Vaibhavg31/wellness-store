import { CouponRepository } from '../repositories/couponRepository.js';
import { OrderRepository } from '../repositories/orderRepository.js';
import { SettingsRepository } from '../repositories/settingsRepository.js';
import { UserRepository } from '../repositories/userRepository.js';

export const FIRST_ORDER_ONLY = 'This coupon is for your first order only';
export const ONLINE_ONLY = 'This coupon works with online payment only. Choose Pay online to use it.';

/** Mirrors backend/lib/CouponService.php exactly (discount math, eligibility, audience rules). */
export class CouponService {
    static TYPES = ['percent', 'flat', 'free_delivery'];
    static AUDIENCES = ['everyone', 'new_customers', 'returning_customers'];

    constructor() {
        this.coupons = new CouponRepository();
        this.orders = new OrderRepository();
        this.settings = new SettingsRepository();
        this.users = new UserRepository();
    }

    static normalizeCode(code) {
        return String(code).toUpperCase().trim();
    }

    async deliverySettings() {
        const settings = await this.settings.get();
        const delivery = settings.delivery || {};
        const codFee = Math.max(0, Math.round(Number(settings.extras?.delivery?.codFee) || 0));
        return { fee: Number(delivery.fee ?? 99), freeThreshold: Number(delivery.freeThreshold ?? 1999), codFee };
    }

    /**
     * Coupons only reduce regular-priced products. Lines already priced by an offer (Buy 1 Get 1, Pick & Mix) or a bundle are
     * left out, so a deal is never discounted twice. "Eligible" is what is left for a coupon to discount (the whole bag by default).
     */
    static eligibleSubtotalOf(items) {
        const sum = (items || []).filter((i) => !i.bundleId && !i.offerId).reduce((t, i) => t + Number(i.price) * Number(i.quantity), 0);
        return Math.round(sum * 100) / 100;
    }

    static cleanAmounts(subtotal, eligibleSubtotal) {
        const full = Math.round(Math.max(0, Number(subtotal) || 0) * 100) / 100;
        const eligible = Number(eligibleSubtotal);
        if (eligibleSubtotal === undefined || eligibleSubtotal === null || !Number.isFinite(eligible)) return { full, eligible: full };
        return { full, eligible: Math.round(Math.min(full, Math.max(0, eligible)) * 100) / 100 };
    }

    async resolveAutoApply(rawSubtotal, userId = null, rawEligible = undefined) {
        const { full: subtotal, eligible } = CouponService.cleanAmounts(rawSubtotal, rawEligible);
        if (subtotal <= 0) return null;

        let best = null;
        let bestSavings = -1;

        for (const coupon of await this.coupons.getAutoApply()) {
            if (coupon.onlineOnly) continue; // it needs to know how the order is paid, which is only chosen at checkout
            if ((await this.eligibilityError(coupon, subtotal, userId, eligible)) !== null) continue;

            const breakdown = await this.calculateBreakdown(subtotal, coupon, eligible);
            let savings = Number(breakdown.discountAmount || 0);
            if (breakdown.freeDeliveryFromCoupon && breakdown.deliveryFee <= 0) {
                const delivery = await this.deliverySettings();
                savings += delivery.fee;
            }

            if (savings > bestSavings) {
                bestSavings = savings;
                best = {
                    valid: true,
                    message: this.successMessage(coupon, breakdown),
                    coupon: this.publicCouponShape(coupon),
                    breakdown,
                    autoApplied: true,
                };
            }
        }

        return best;
    }

    async validate(code, rawSubtotal, userId = null, rawEligible = undefined, who = {}) {
        const { full: subtotal, eligible } = CouponService.cleanAmounts(rawSubtotal, rawEligible);
        const normalized = CouponService.normalizeCode(code);
        if (!normalized) return { valid: false, message: 'Enter a coupon code' };

        const coupon = await this.coupons.findByCode(normalized);
        if (!coupon) return { valid: false, message: 'That code is not valid. Please check it and try again.' };

        const error = await this.eligibilityError(coupon, subtotal, userId, eligible, who);
        if (error !== null) return { valid: false, message: error };

        const breakdown = await this.calculateBreakdown(subtotal, coupon, eligible);
        return { valid: true, message: this.successMessage(coupon, breakdown), coupon: this.publicCouponShape(coupon), breakdown };
    }

    async calculateBreakdown(rawSubtotal, coupon, rawEligible = undefined) {
        const delivery = await this.deliverySettings();
        const { full: subtotal, eligible } = CouponService.cleanAmounts(rawSubtotal, rawEligible);

        const type = coupon.type || 'percent';
        const value = Number(coupon.value || 0);
        const maxDiscount = Number(coupon.maxDiscount || 0);

        let discountAmount = 0;
        let uncapped = 0;
        const freeDeliveryFromThreshold = subtotal >= delivery.freeThreshold;
        const freeDeliveryFromCoupon = type === 'free_delivery';

        // A coupon takes off whole rupees: with paise the screen showed rounded figures that did not add up to the total
        // (545 - 55 + 49 shown next to a total of 540).
        if (type === 'percent') {
            discountAmount = Math.round(eligible * value / 100);
            uncapped = discountAmount;
            if (maxDiscount > 0) discountAmount = Math.min(discountAmount, Math.floor(maxDiscount));
            discountAmount = Math.min(discountAmount, eligible);
        } else if (type === 'flat') {
            discountAmount = Math.min(Math.round(value), eligible);
        }

        let deliveryFee = delivery.fee;
        if (freeDeliveryFromThreshold || freeDeliveryFromCoupon) deliveryFee = 0;

        const total = Math.round(Math.max(0, subtotal - discountAmount + deliveryFee) * 100) / 100;

        return {
            subtotal,
            discountAmount: Math.round(discountAmount * 100) / 100,
            deliveryFee: Math.round(deliveryFee * 100) / 100,
            total,
            freeDeliveryFromThreshold,
            freeDeliveryFromCoupon,
            couponType: type,
            couponValue: value,
            // What the coupon touched: it discounts the eligible part only, up to maxDiscount. The storefront shows this plainly.
            eligibleSubtotal: eligible,
            excludedSubtotal: Math.round((subtotal - eligible) * 100) / 100,
            maxDiscount,
            capped: type === 'percent' && maxDiscount > 0 && uncapped > maxDiscount,
        };
    }

    async enrichWithStats(coupon) {
        const stats = await this.statsForCoupon(coupon.code || '');
        return { ...coupon, stats };
    }

    async statsForCoupon(code) {
        const normalized = CouponService.normalizeCode(code);
        const stats = await this.orders.statsForCoupon(normalized);

        let totalDiscountGiven = stats.totalDiscountGiven;
        if (stats.freeDeliveryOrdersMissingSavedAmount > 0) {
            totalDiscountGiven += stats.freeDeliveryOrdersMissingSavedAmount * (await this.deliverySettings()).fee;
        }

        return {
            totalOrders: stats.totalOrders,
            uniqueCustomers: stats.uniqueCustomers,
            totalRevenue: Math.round(stats.totalRevenue * 100) / 100,
            totalDiscountGiven: Math.round(totalDiscountGiven * 100) / 100,
        };
    }

    async recordUsage(couponId) { return this.coupons.incrementUsage(couponId); }
    async releaseUsage(couponId) { return this.coupons.decrementUsage(couponId); }

    async eligibilityError(coupon, subtotal, userId, eligibleSubtotal = subtotal, who = {}) {
        if (!coupon.isEnabled) return 'This coupon is no longer active';

        const now = Date.now();
        const startsAt = String(coupon.startsAt || '').trim();
        if (startsAt) {
            const startTs = new Date(startsAt).getTime();
            if (!Number.isNaN(startTs) && now < startTs) return 'This coupon is not active yet';
        }

        const expiresAt = String(coupon.expiresAt || '').trim();
        if (expiresAt) {
            const endTs = new Date(expiresAt).getTime();
            if (!Number.isNaN(endTs) && now > endTs) return 'This coupon has expired';
        }

        // A coupon meant for online payment is refused once the order is to be paid in cash.
        if (coupon.onlineOnly && who.payment === 'cod') return ONLINE_ONLY;

        const type = coupon.type || 'percent';
        const reduces = type === 'percent' || type === 'flat';
        if (reduces && subtotal > 0 && eligibleSubtotal <= 0) {
            return 'Coupons work on regular-priced products only. Everything in your bag is already on an offer or bundle price.';
        }
        // The minimum counts only what the coupon can discount (a free-delivery coupon looks at the whole bag).
        const minOrder = Number(coupon.minOrderAmount || 0);
        const counted = reduces ? eligibleSubtotal : subtotal;
        if (minOrder > 0 && counted < minOrder) {
            const gap = Math.ceil(minOrder - counted);
            return reduces && subtotal > eligibleSubtotal
                ? `Add ₹${gap} more of regular-priced products to use this coupon (offer and bundle items do not count).`
                : `Add ₹${gap} more to use this coupon. It needs an order of at least ₹${Math.round(minOrder)}.`;
        }

        const maxUses = Number(coupon.maxUses || 0);
        const usageCount = Number(coupon.usageCount || 0);
        if (maxUses > 0 && usageCount >= maxUses) return 'This coupon has reached its usage limit';

        if (userId) {
            const maxPerUser = Number(coupon.maxUsesPerUser || 0);
            if (maxPerUser > 0) {
                if ((await this.countUserUses(coupon.code || '', userId)) >= maxPerUser) {
                    return (await this.countUserUses(coupon.code || '', userId, { paidOnly: true })) >= maxPerUser
                        ? 'You have already used this coupon'
                        : 'You have already used this coupon on an order that is waiting for payment. Pay for that order, or cancel it to use the coupon again.';
                }
            }
        }

        return this.audienceError(coupon, userId, who);
    }

    /**
     * Whether a coupon is still worth showing this shopper in "Coupons for you": not expired, not used up, not already used the most times
     * they may, and meant for them (a first-order coupon is hidden once they have ordered). The bag is not looked at here, so a coupon that
     * only needs a bigger bag still shows, with what is missing. A guest who would need to sign in still sees it.
     */
    async listableFor(coupon, userId) {
        const reason = await this.eligibilityError(coupon, 1e9, userId, 1e9);
        return !reason || (!userId && reason.startsWith('Sign in'));
    }

    /**
     * Whether this shopper has ordered before. Looks at their account, the email on their account and every mobile number they
     * are known by (their account's, plus the one on the delivery address at checkout), so a second account does not make
     * someone "new" again.
     */
    async hasOrderedBefore(userId, who = {}) {
        const user = userId ? await this.users.getById(userId) : null;
        const count = await this.orders.countEarlierOrders({ userId, email: user?.email || who.email || '', phones: [user?.phone, who.phone] });
        return count > 0;
    }

    async audienceError(coupon, userId, who = {}) {
        const audience = coupon.audience || 'everyone';
        if (audience === 'everyone') return null;

        const signedIn = Boolean(userId);

        if (audience === 'new_customers') {
            // A guest has no history to check; checkout needs an account, and the check runs again when the order is placed.
            if (signedIn && (await this.hasOrderedBefore(userId, who))) return FIRST_ORDER_ONLY;
            return null;
        }

        if (audience === 'returning_customers') {
            if (!signedIn) return "Sign in to use this offer. It's for returning customers";
            const minOrders = Math.max(1, Number(coupon.minPreviousOrders ?? 1));
            if ((await this.orders.countNonCancelledOrders(userId)) < minOrders) {
                return minOrders > 1 ? `This offer opens after ${minOrders} orders with us` : 'This offer is for returning customers only';
            }
            return null;
        }

        return null;
    }

    async countUserUses(code, userId, options) {
        return this.orders.countUsagesOfCouponByUser(CouponService.normalizeCode(code), userId, '', options);
    }

    successMessage(coupon, breakdown) {
        const type = coupon.type || 'percent';
        const value = Number(coupon.value || 0);

        if (type === 'free_delivery') return 'Free delivery applied!';
        const saved = Math.round(breakdown.discountAmount);
        if (type === 'flat') return `You save ₹${saved} with this coupon`;
        if (breakdown.discountAmount > 0) {
            return breakdown.capped
                ? `${value}% off, capped at ₹${Math.round(breakdown.maxDiscount)}. You save ₹${saved}`
                : `${value}% off. You save ₹${saved}`;
        }
        return 'Coupon applied successfully';
    }

    publicCouponShape(coupon) {
        return {
            id: coupon.id || '',
            code: coupon.code || '',
            title: coupon.title || '',
            description: coupon.description || '',
            type: coupon.type || 'percent',
            value: Number(coupon.value || 0),
            minOrderAmount: Number(coupon.minOrderAmount || 0),
            maxDiscount: Number(coupon.maxDiscount || 0),
            label: CouponService.labelFor(coupon),
            firstOrderOnly: (coupon.audience || 'everyone') === 'new_customers',
            onlineOnly: Boolean(coupon.onlineOnly),
        };
    }

    static labelFor(coupon) {
        const type = coupon.type || 'percent';
        const value = Number(coupon.value || 0);
        return type === 'free_delivery' ? 'Free Delivery' : type === 'flat' ? `₹${Math.round(value)} OFF` : `${value}% OFF`;
    }

    publicListShape(coupon) {
        const type = coupon.type || 'percent';
        const value = Number(coupon.value || 0);
        const label = CouponService.labelFor(coupon);

        return {
            id: coupon.id || '',
            code: coupon.code || '',
            title: coupon.title || '',
            description: coupon.description || '',
            type,
            value,
            label,
            minOrderAmount: Number(coupon.minOrderAmount || 0),
            maxDiscount: Number(coupon.maxDiscount || 0),
            firstOrderOnly: (coupon.audience || 'everyone') === 'new_customers',
            onlineOnly: Boolean(coupon.onlineOnly),
        };
    }
}
