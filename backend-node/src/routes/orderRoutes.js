import { Router } from 'express';
import crypto from 'node:crypto';
import { requireCustomer, requireAdmin, optionalCustomer } from '../lib/auth.js';
import { asyncRoute, sendJson, sendError, sendCsv, HttpError } from '../lib/response.js';
import { generateId } from '../lib/db.js';
import { checkRateLimit } from '../lib/rateLimiter.js';
import { earlierOrderId, oneAtATime, rememberOrder } from '../lib/orderGate.js';
import { indiaDateTime } from '../lib/shopTime.js';
import { exportTablePdf } from '../lib/exportHelper.js';
import { revenueForOrder } from '../lib/orderRevenue.js';
import * as addressBookHelper from '../lib/addressBookHelper.js';
import { validateAddress } from '../lib/addressHelper.js';
import { assertText, isPersonName, isValidEmail } from '../lib/validate.js';
import * as otpConfig from '../lib/otpConfig.js';
import { isOtpEnabled } from '../lib/servicesConfig.js';
import { isEmailVerified } from './authRoutes.js';
import { OrderRepository } from '../repositories/orderRepository.js';
import { ProductRepository } from '../repositories/productRepository.js';
import { CouponRepository } from '../repositories/couponRepository.js';
import { BundleRepository } from '../repositories/bundleRepository.js';
import { OfferRepository } from '../repositories/offerRepository.js';
import { SettingsRepository } from '../repositories/settingsRepository.js';
import { UserRepository } from '../repositories/userRepository.js';
import { CouponService } from '../services/couponService.js';
import * as razorpay from '../services/razorpayService.js';
import * as emailService from '../services/emailService.js';
import { recordPurchase } from '../lib/analytics.js';
import { clubConfig, memberPriceFor } from '../lib/club.js';
import { bogoUnitPrice, mixBoxPricing, round2 } from '../lib/pricing.js';
import { ADMIN_CANCEL_REASONS, CANCEL_REASONS, CANCELLABLE_STATUSES, RETURN_REASONS, RETURN_WINDOW_DAYS, reasonLabel } from '../lib/orderReasons.js';
import { createPaymentFlow, isAwaitingPayment, paymentDeadline, paymentWindowMinutes } from '../lib/onlinePayments.js';

const router = Router();
const repo = new OrderRepository();
const products = new ProductRepository();
const coupons = new CouponRepository();
const bundles = new BundleRepository();
const offers = new OfferRepository();
const couponService = new CouponService();
const users = new UserRepository();

const ALLOWED_STATUSES = ['placed', 'confirmed', 'packed', 'shipped', 'delivered', 'cancelled', 'returned', 'out_for_delivery'];

// ── Helpers ──────────────────────────────────────────────────────────────

async function dispatchOrderEmail(order, event, prevStatus = null) {
    try {
        if (event === 'confirmed' && prevStatus !== null) {
            if (order.payment === 'razorpay' && order.paymentStatus === 'paid' && prevStatus === 'confirmed') return;
        }
        const allowed = ['placed', 'confirmed', 'out_for_delivery', 'delivered', 'cancelled', 'packed', 'shipped', 'payment_failed'];
        if (!allowed.includes(event)) return;
        await emailService.handleOrderEvent(order, event);
    } catch (err) {
        console.error(`[Brevo] Order email failed for ${order.id || 'unknown'}: ${err?.message || err}`);
    }
}

function deriveStatusHistory(order) {
    const history = [{ status: 'placed', at: order.createdAt || new Date().toISOString(), by: 'system', note: 'Order placed' }];
    const current = order.status || 'placed';
    if (current !== 'placed') {
        history.push({ status: current, at: order.updatedAt || order.paidAt || order.createdAt || new Date().toISOString(), by: 'system', note: 'Status updated' });
    }
    return history;
}

function enrichOrder(order) {
    if (!order.statusHistory || !Array.isArray(order.statusHistory) || order.statusHistory.length === 0) {
        order.statusHistory = deriveStatusHistory(order);
    }
    if (order.paymentStatus === undefined && order.payment === 'cod') order.paymentStatus = 'cod';
    if (isAwaitingPayment(order)) order.paymentDeadline = paymentDeadline(order).toISOString();
    return order;
}

/**
 * What the customer sees of their own order: the shop's internal notes, the payment signature and the refund error text
 * stay in the admin. (The admin notes used to be sent to the customer's browser with every order.)
 */
function customerView(order) {
    if (!order) return order;
    const { adminNotes, razorpaySignature, refundError, createdBy, stockAdjusted, ...rest } = enrichOrder(order); // eslint-disable-line no-unused-vars
    return rest;
}

function buildStatusChange(order, status, note, by) {
    const now = new Date().toISOString();
    const history = Array.isArray(order.statusHistory) && order.statusHistory.length > 0 ? [...order.statusHistory] : deriveStatusHistory(order);

    const last = history[history.length - 1];
    if (!last || last.status !== status) {
        history.push({ status, at: now, by, note: note ?? '' });
    }

    const changes = { status, statusHistory: history, updatedAt: now };
    if (status === 'cancelled') changes.cancelledAt = now;
    return changes;
}

function appendAdminNote(order, note) {
    const existing = String(order.adminNotes || '').trim();
    const stamp = `${new Date().toISOString().slice(0, 16).replace('T', ' ')}: ${note}`;
    return existing ? `${existing}\n${stamp}` : stamp;
}

async function adjustItemStock(item, delta) {
    const variantId = String(item.variantId || '');
    if (variantId) return products.adjustVariantStock(variantId, delta);
    return products.adjustStock(String(item.productId || ''), delta);
}

async function restoreStockItems(items) {
    for (const item of items) await adjustItemStock(item, Number(item.quantity));
}

async function decrementStock(items) {
    const done = [];
    for (const item of items) {
        const ok = await adjustItemStock(item, -Number(item.quantity));
        if (!ok) {
            await restoreStockItems(done);
            throw new HttpError('Stock changed while placing order. Please refresh and try again.', 400);
        }
        done.push(item);
    }
}

async function decrementStockForDirectItems(items) {
    const done = [];
    for (const item of items) {
        if (item.isCustom || String(item.productId || '').startsWith('custom-')) continue;
        const productId = String(item.productId || '');
        if (!productId) continue;
        const ok = await adjustItemStock(item, -Number(item.quantity));
        if (!ok) {
            await restoreStockItems(done);
            throw new HttpError(`Stock unavailable for "${item.title || productId}". Disable stock adjustment or reduce quantity.`, 400);
        }
        done.push(item);
    }
}

async function releaseCouponForOrder(order) {
    const couponId = String(order.couponId || '').trim();
    if (!couponId) return;
    await couponService.releaseUsage(couponId);
}

/** False only for an admin-created order saved with "Take these items out of stock" switched off. */
const takesStock = (order) => !(order.orderSource === 'direct' && order.stockAdjusted === false);

/**
 * Moving a cancelled order back to an active status takes its stock (and coupon use) again; otherwise the stock that
 * cancelling returned to the shelf would be sold twice. Refused when the shelf no longer has enough.
 */
async function reserveStockForReopenedOrder(order) {
    if (!Array.isArray(order.items)) return;
    if (takesStock(order)) {
        try {
            if (order.orderSource === 'direct') await decrementStockForDirectItems(order.items);
            else await decrementStock(order.items);
        } catch (err) {
            if (err instanceof HttpError) throw new HttpError('Not enough stock to reopen this cancelled order. Restock the items first.', 400);
            throw err;
        }
    }
    const couponId = String(order.couponId || '').trim();
    if (couponId) await couponService.recordUsage(couponId);
}

async function restoreStockForOrder(order) {
    const items = order.items;
    if (!Array.isArray(items) || !takesStock(order)) return;
    await restoreStockItems(items);
}

/**
 * Gives stock (and the coupon use) back when an order is cancelled, and takes them again when it is reopened. The status
 * is claimed with a conditional write, so two people pressing the button at once (or the shop and the customer) cannot
 * move the same stock twice. False when the order changed in the meantime.
 */
async function moveStockForStatus(order, status) {
    const prev = order.status || '';
    const cancelling = status === 'cancelled' && prev !== 'cancelled';
    const reopening = prev === 'cancelled' && status !== 'cancelled';
    if (!cancelling && !reopening) return true;
    const claim = () => repo.updateIf(order.id, { status: prev }, { status, updatedAt: new Date().toISOString() });
    if (cancelling) {
        if (!(await claim())) return false;
        await restoreStockForOrder(order);
        await releaseCouponForOrder(order);
        return true;
    }
    await reserveStockForReopenedOrder(order);
    if (await claim()) return true;
    await restoreStockForOrder(order);
    await releaseCouponForOrder(order);
    return false;
}

// Online payment lifecycle (confirm, retry, switch to cash, unpaid timeout, refunds, webhook): see lib/onlinePayments.js.
const paymentFlow = createPaymentFlow({
    statusChange: buildStatusChange,
    restoreStock: restoreStockForOrder,
    releaseCoupon: releaseCouponForOrder,
    sendEmail: dispatchOrderEmail,
    trackPurchase: (order, ids, userId) => trackPurchase(order, ids, userId),
});

/** Cancels orders left unpaid past their payment window (started once from server.js). */
export const startUnpaidOrderSweep = () => paymentFlow.startSweep();
export const sweepUnpaidOrders = () => paymentFlow.sweep();

/** After an order paid online is cancelled or returned: send the money back through Razorpay. Never fails the request. */
async function refundIfPaidOnline(order, reason, by) {
    if (!order || order.payment !== 'razorpay' || order.paymentStatus !== 'paid' || order.refundStatus === 'refunded') return order;
    try {
        return await paymentFlow.refundOrder(order, { reason, by });
    } catch (err) {
        console.error(`[payments] automatic refund failed for ${order.id}: ${err.message}`);
        return (await repo.getById(order.id)) || order;
    }
}

/** The signed-in customer's own order, or a 404 (never tells whether someone else's order id exists). */
async function ownOrder(req, res) {
    const payload = await requireCustomer(req);
    const order = await repo.getById(String(req.params.id || req.body?.orderId || ''));
    if (!order || order.userId !== payload.userId) {
        sendError(res, 'Order not found', 404);
        return null;
    }
    return { payload, order };
}

function normalizePhone10(phone) {
    const digits = String(phone || '').replace(/\D/g, '');
    if (digits.length < 10) return '';
    return digits.slice(-10);
}

async function requireVerifiedEmail(userId) {
    if (!userId) throw new HttpError('User not found', 401);
    const user = await users.getById(userId);
    if (!user) throw new HttpError('User not found', 404);
    if (!isEmailVerified(user)) throw new HttpError('Please verify your email address before placing an order.', 403);
}

async function requireVerifiedPhone(userId, orderPhone) {
    if (!(await isOtpEnabled()) || (await otpConfig.shouldSkipOtpVerify())) return;
    if (!userId) throw new HttpError('User not found', 401);
    const user = await users.getById(userId);
    if (!user) throw new HttpError('User not found', 404);
    if (!user.phoneVerified) throw new HttpError('Please verify your mobile number before placing an order.', 403);

    const accountPhone = normalizePhone10(user.phone);
    const shippingPhone = normalizePhone10(orderPhone);
    if (!accountPhone || !shippingPhone) throw new HttpError('A valid verified mobile number is required', 400);
    if (accountPhone !== shippingPhone) throw new HttpError('Order mobile must match your verified account number.', 400);
}

async function validatePaymentMethod(payment, items) {
    const settings = await new SettingsRepository().get();
    const payments = settings.payments || {};
    const codGlobal = payments.codEnabled !== false;
    const onlineGlobal = payments.onlinePaymentEnabled !== false;

    if (payment === 'cod') {
        if (!codGlobal) throw new HttpError('Cash on Delivery is not available at the moment', 400);
        for (const line of items) {
            const product = await products.getPublicById(String(line.productId || ''));
            if (product && product.codEnabled === false) throw new HttpError('Cash on Delivery is not available for one or more items in your bag', 400);
        }
        return;
    }

    if (!onlineGlobal) throw new HttpError('Online payment is not available at the moment', 400);
    if (!razorpay.isRazorpayConfigured()) throw new HttpError('Online payment is temporarily unavailable. Please use Cash on Delivery.', 503);
    for (const line of items) {
        const product = await products.getPublicById(String(line.productId || ''));
        if (product && product.onlinePaymentEnabled === false) throw new HttpError('Online payment is not available for one or more items in your bag', 400);
    }
}

/**
 * Prices every bag line from the database (never from what the browser sent) and checks stock.
 * Lines can be priced four ways: a bundle's share, an offer page (Buy 1 Get 1 pairs, Pick & Mix boxes), the Chikit Club
 * member price (members only), or the plain price. Offers and the club price never stack on the same line; a member's Pick & Mix
 * box is priced the better of the box price and the Club prices of the same products (mixBoxPricing).
 */
async function validateAndBuildItems(rawItems, { isMember = false } = {}) {
    if (rawItems.length === 0) throw new HttpError('Your bag is empty', 400);
    if (rawItems.length > 100) throw new HttpError('There are too many items in your bag', 400);

    const club = await clubConfig();
    // The rules below are about the bag as a whole, so a bag split into many lines cannot get round them.
    const perItem = new Map(); // "product|pack|offer" → units asked for (the per-item limit)
    const shelf = new Map(); // one stock count → { wanted, stock, title }
    const bundleSets = new Map(); // bundleId → { title, members, picked }
    const takeFromShelf = (key, wanted, stock, title) => {
        const entry = shelf.get(key) ?? { wanted: 0, stock, title };
        entry.wanted += wanted;
        shelf.set(key, entry);
    };
    const offerCache = new Map();
    const liveOffer = async (offerId) => {
        if (!offerCache.has(offerId)) offerCache.set(offerId, await offers.getByIdLive(offerId));
        const offer = offerCache.get(offerId);
        if (!offer) throw new HttpError('One of the offers in your bag has ended. Please update your bag.', 400);
        return offer;
    };

    const built = [];
    const mixLines = new Map(); // "offerId|group" → [{ index, listPrice, offer, productId }]

    for (const line of rawItems) {
        if (!line || typeof line !== 'object') throw new HttpError('One of the items in your bag is not valid. Please update your bag.', 400);

        const productId = String(line.productId || '');
        const variantId = String(line.variantId || '').trim();
        const bundleId = String(line.bundleId || '').trim();
        const offerId = String(line.offerId || '').trim();
        // Only a whole number counts: "abc", true, {}, Infinity and "1.5" used to slip through parseInt as NaN / a silent 1.
        const qty = ['number', 'string'].includes(typeof line.quantity) ? Number(line.quantity) : NaN;

        if (!productId || !Number.isInteger(qty) || qty < 1) throw new HttpError('Each item in your bag needs a quantity of at least 1. Please update your bag.', 400);
        // Nobody needs more than 9 of one item (a Buy 1 Get 1 line holds the free ones too, so 18). Bundles have their own fixed quantity.
        if (!bundleId && qty > (offerId ? 18 : 9)) throw new HttpError(`You can order up to 9 of one item. Please lower the quantity.`, 400);

        const product = await products.getPublicById(productId);
        // Said to the shopper, so it names the item as their bag did, never an internal id.
        if (!product) throw new HttpError(`${typeof line.title === 'string' && line.title.trim() ? `"${line.title.trim().slice(0, 120)}"` : 'An item in your bag'} is no longer available. Please remove it from your bag and try again.`, 400);

        const title = product.title || '';

        if (bundleId) {
            const bundleLine = await bundles.priceForProduct(bundleId, productId);
            if (!bundleLine) throw new HttpError(`That bundle is no longer available for "${title}"`, 400);
            if (qty !== bundleLine.quantity) throw new HttpError(`Please add the full bundle for "${bundleLine.bundleTitle}"`, 400);

            const displayTitle = `${title} · ${bundleLine.bundleTitle}`;
            if (bundleLine.stock < qty) {
                throw new HttpError(bundleLine.stock <= 0 ? `"${title}" is out of stock` : `Only ${bundleLine.stock} left for "${title}". Please update your bag`, 400);
            }

            if (!bundleSets.has(bundleId)) bundleSets.set(bundleId, { title: bundleLine.bundleTitle, members: bundleLine.members, picked: [] });
            bundleSets.get(bundleId).picked.push(productId);
            takeFromShelf(bundleLine.variantId ? `v:${bundleLine.variantId}` : `p:${productId}`, qty, bundleLine.stock, title);

            built.push({
                productId, variantId: bundleLine.variantId, variantLabel: null, bundleId, bundleTitle: bundleLine.bundleTitle,
                title: displayTitle, price: bundleLine.unitPrice, quantity: qty,
                image: product.images?.[0] ?? (line.image ?? ''),
            });
            continue;
        }

        if (product.hasVariants && !variantId) throw new HttpError(`Please choose an option (pack size) for "${product.title}"`, 400);
        const variant = variantId ? await products.getVariant(productId, variantId) : null;
        if (variantId && !variant) throw new HttpError(`Selected option is no longer available for "${product.title}"`, 400);

        const stock = variant ? variant.stock : Number(product.stock || 0);
        const displayTitle = variant ? `${title} · ${variant.label}` : title;

        if (stock < qty) {
            throw new HttpError(stock <= 0 ? `"${displayTitle}" is out of stock` : `Only ${stock} left for "${displayTitle}". Please update your bag`, 400);
        }

        const itemKey = `${productId}|${variant?.id ?? ''}|${offerId}`;
        perItem.set(itemKey, (perItem.get(itemKey) ?? 0) + qty);
        if (perItem.get(itemKey) > (offerId ? 18 : 9)) throw new HttpError('You can order up to 9 of one item. Please lower the quantity.', 400);
        takeFromShelf(variant ? `v:${variant.id}` : `p:${productId}`, qty, stock, displayTitle);

        const listPrice = variant ? variant.price : Number(product.price || 0);
        const memberUnit = variant
            ? memberPriceFor({ price: variant.price, clubPrice: variant.clubPrice, eligible: product.clubEligible !== false }, club)
            : product.memberPrice;
        let price = listPrice;
        let offerRef = null;

        if (offerId) {
            const offer = await liveOffer(offerId);
            if (!(offer.allProducts || offer.productIds.includes(productId))) throw new HttpError(`"${title}" is not part of the "${offer.title}" offer`, 400);
            if (offer.kind === 'bogo') {
                if (qty % 2 !== 0) throw new HttpError(`"${title}" is Buy 1 Get 1 Free: please add it in pairs`, 400);
                price = bogoUnitPrice(listPrice);
            } else if (offer.kind === 'mix_match') {
                if (qty !== 1) throw new HttpError(`Each product can be picked once in "${offer.title}"`, 400);
                const key = `${offerId}|${String(line.offerGroup || 'box')}`;
                if (!mixLines.has(key)) mixLines.set(key, []);
                mixLines.get(key).push({ index: built.length, listPrice, memberUnit, offer, productId });
            } else {
                throw new HttpError(`"${offer.title}" is not a pricing offer`, 400);
            }
            offerRef = offer;
        } else if (isMember) {
            if (memberUnit) price = memberUnit;
        }

        built.push({
            productId, variantId: variant?.id ?? null, variantLabel: variant?.label ?? null,
            title: displayTitle, price, quantity: qty, image: product.images?.[0] ?? (line.image ?? ''),
            ...(offerRef ? { offerId: offerRef.id, offerTitle: offerRef.title } : {}),
            ...(!offerRef && price < listPrice ? { offerTitle: club.cardName } : {}),
        });
    }

    // A bundle price is for the whole bundle: each of its products, once. Otherwise one product could be bought at the
    // bundle discount without the rest.
    for (const set of bundleSets.values()) {
        const whole = set.picked.length === set.members.length && set.members.every((id) => set.picked.includes(id));
        if (!whole) throw new HttpError(`Please add the whole "${set.title}" bundle, once: its price needs every product in it. Remove it from your bag and add it again.`, 400);
    }
    for (const { wanted, stock, title } of shelf.values()) {
        if (wanted > stock) throw new HttpError(`Only ${stock} left for "${title}". Please update your bag`, 400);
    }

    // Each Pick & Mix box must hold exactly the offer's number of different products; its lines are then priced as one box.
    for (const group of mixLines.values()) {
        const { offer } = group[0];
        if (group.length !== offer.pickCount) throw new HttpError(`Your "${offer.title}" box needs exactly ${offer.pickCount} different products`, 400);
        if (new Set(group.map((g) => g.productId)).size !== group.length) throw new HttpError('Each product can only be picked once in a box', 400);
        // A member pays the lower of the box price and the Club prices of the same products (see mixBoxPricing).
        const { units, byClub } = mixBoxPricing(group.map((g) => g.listPrice), group.map((g) => g.memberUnit), offer.price, isMember);
        // The box price is a saving, so the picks must be worth at least that much; a cheaper trio is just bought one by one.
        const worth = round2(group.reduce((sum, g) => sum + g.listPrice, 0));
        if (worth < offer.price) throw new HttpError(`The "${offer.title}" box needs products worth at least ₹${Math.round(offer.price)} (yours come to ₹${Math.round(worth)}). Please swap in a pricier product.`, 400);
        group.forEach((g, i) => {
            built[g.index].price = units[i];
            if (byClub) built[g.index].offerTitle = club.cardName;
        });
    }

    const subtotal = built.reduce((sum, item) => sum + item.price * item.quantity, 0);
    return { items: built, subtotal: round2(subtotal) };
}

/**
 * What a bag costs, worked out the way it is charged: every line priced from the database, then the coupon, then delivery.
 * Placing an order and "what will this cost?" (/orders/quote) both use this, so the two can never disagree. A coupon that
 * does not apply is reported in `couponError` and left out of the figures.
 */
async function priceBag(body, userId, who = {}, payment = '') {
    const buyer = userId ? await users.getById(userId) : null;
    const { items, subtotal } = await validateAndBuildItems(body.items, { isMember: Boolean(buyer?.clubMember) });
    const delivery = await couponService.deliverySettings();
    const baseDeliveryFee = subtotal >= delivery.freeThreshold ? 0 : delivery.fee;
    // A coupon only discounts regular-priced lines: offer and bundle lines already carry their own deal.
    const eligibleSubtotal = CouponService.eligibleSubtotalOf(items);

    const couponCode = CouponService.normalizeCode(body.couponCode || '');
    const bag = { items, subtotal, couponCode, couponRecord: null, couponType: '', couponError: '', discountAmount: 0, deliveryFee: baseDeliveryFee, deliverySaved: 0 };
    if (couponCode) {
        const validation = await couponService.validate(couponCode, subtotal, userId || null, eligibleSubtotal, who);
        if (!validation.valid) {
            bag.couponError = validation.message || 'Invalid coupon';
        } else {
            bag.couponRecord = await coupons.findByCode(couponCode);
            const breakdown = validation.breakdown || (await couponService.calculateBreakdown(subtotal, bag.couponRecord || {}, eligibleSubtotal));
            bag.discountAmount = Number(breakdown.discountAmount || 0);
            bag.deliveryFee = Number(breakdown.deliveryFee ?? baseDeliveryFee);
            bag.couponType = breakdown.couponType || '';
            if (breakdown.freeDeliveryFromCoupon && baseDeliveryFee > 0) bag.deliverySaved = baseDeliveryFee;
        }
    }
    // Paying cash on delivery costs a little extra; paying online does not. Only a bag that is being priced for COD carries it.
    bag.codFee = payment === 'cod' ? delivery.codFee : 0;
    bag.total = round2(Math.max(0, subtotal - bag.discountAmount + bag.deliveryFee) + bag.codFee);
    return bag;
}

/** The priced bag as the shopper may see it. The lines are in the order they were sent. */
const quoteView = (bag) => ({
    lines: bag.items.map((i) => ({ productId: i.productId, variantId: i.variantId || null, bundleId: i.bundleId || null, offerId: i.offerId || null, title: i.title, price: i.price, quantity: i.quantity })),
    subtotal: bag.subtotal, discountAmount: bag.discountAmount, deliveryFee: bag.deliveryFee, codFee: bag.codFee || 0, total: bag.total, couponCode: bag.couponError ? '' : bag.couponCode, couponError: bag.couponError,
});

async function buildDirectOrderItems(rawItems) {
    if (rawItems.length === 0) throw new HttpError('At least one item is required', 400);

    const built = [];
    let subtotal = 0;

    for (const line of rawItems) {
        if (!line || typeof line !== 'object') throw new HttpError('Invalid line item', 400);

        const title = String(line.title || '').trim();
        const qty = ['number', 'string'].includes(typeof line.quantity) ? Number(line.quantity) : NaN;
        const price = Number(line.price || 0);
        let productId = String(line.productId || '').trim();

        if (!title || !Number.isInteger(qty) || qty < 1) throw new HttpError('Each item needs a title and a whole-number quantity ≥ 1', 400);
        if (!Number.isFinite(price) || price < 0) throw new HttpError('Item price must be a number that is not negative', 400);
        if (!Number.isInteger(price)) throw new HttpError(`The price of "${title}" must be in whole rupees (no paise)`, 400);

        let image = String(line.image || '').trim();
        let isCustom = !productId || productId.startsWith('custom-');

        let product = null;
        if (!isCustom && productId) {
            product = await products.getById(productId);
            if (!product) throw new HttpError(`"${title}" is no longer in the catalog. Pick the product again.`, 400);
            if (!image && product.images?.[0]) image = String(product.images[0]);
        } else {
            productId = productId || `custom-${crypto.randomBytes(4).toString('hex')}`;
            isCustom = true;
        }

        // A product sold in pack sizes keeps its stock per size, so the size must be known: without it the sale was saved
        // but no pack ever left the stock.
        const variantId = isCustom ? '' : String(line.variantId || '').trim();
        let variantLabel = null;
        if (!isCustom && (product.variants?.length || 0) > 0) {
            const variant = variantId ? await products.getVariant(productId, variantId) : null;
            if (!variant) throw new HttpError(`Choose the pack size for "${title}"`, 400);
            variantLabel = variant.label ?? null;
        }
        if (qty > 10000) throw new HttpError(`The quantity for "${title}" looks too high`, 400);

        built.push({
            productId, variantId: variantId || null, variantLabel, title,
            price: Math.round(price * 100) / 100, quantity: qty, image, isCustom,
        });
        subtotal += price * qty;
    }

    return { items: built, subtotal: Math.round(subtotal * 100) / 100 };
}

function filtersFromQuery(query) {
    return {
        status: query.status || '', payment: query.payment || '', search: query.search || '',
        from: query.from || '', to: query.to || '', sort: query.sort || 'createdAt', order: query.order || 'desc',
        source: query.source || '',
        cancelledBy: query.cancelledBy || '', view: query.view || '',
    };
}

// ── Routes ───────────────────────────────────────────────────────────────

/** Funnel analytics: best-effort, a sale must never fail because the visit could not be recorded. */
async function trackPurchase(order, ids, userId) {
    try {
        await recordPurchase({ visitorId: ids?.visitorId, sessionId: ids?.sessionId, userId: userId || null, order });
    } catch (err) {
        console.error('[analytics] could not record purchase:', err.message);
    }
}

router.get('/orders', asyncRoute(async (req, res) => {
    const payload = await requireCustomer(req);
    const orders = await repo.getByUserId(payload.userId);
    sendJson(res, orders.map(customerView));
}, 'Failed to fetch orders'));

router.get('/orders/admin/all', asyncRoute(async (req, res) => {
    requireAdmin(req);
    const orders = await repo.listAdminFiltered(filtersFromQuery(req.query));
    sendJson(res, orders.map(enrichOrder));
}, 'Failed to fetch orders'));

/**
 * The tabs of the admin's Orders page (All, New, In progress, Delivered, Cancelled, Returns), as the same rules the page uses, so an
 * export of "Cancelled" holds exactly the orders the Cancelled tab shows. packed / shipped are the older names of confirmed / out for delivery.
 */
const ORDER_VIEWS = {
    all: () => true,
    new: (o) => o.status === 'placed',
    active: (o) => !['placed', 'delivered', 'cancelled', 'returned'].includes(o.status),
    delivered: (o) => o.status === 'delivered',
    cancelled: (o) => o.status === 'cancelled' || o.status === 'returned',
    returns: (o) => Boolean(o.returnStatus),
};
const VIEW_NAMES = { all: 'all', new: 'new', active: 'in-progress', delivered: 'delivered', cancelled: 'cancelled', returns: 'returns' };
const SOURCE_NAMES = { website: 'website-orders', direct: 'direct-orders' };

router.get('/orders/admin/export', asyncRoute(async (req, res) => {
    requireAdmin(req);
    const filters = filtersFromQuery(req.query);
    const view = ORDER_VIEWS[filters.view] ? filters.view : 'all';
    const orders = (await repo.listAdminFiltered(filters)).filter(ORDER_VIEWS[view]);

    const format = String(req.query.format || 'csv').toLowerCase();
    if (!['csv', 'pdf'].includes(format)) return sendError(res, 'Invalid export format. Use csv or pdf.', 400);

    const headers = ['Order ID', 'Date (India time)', 'Status', 'Source', 'Customer Name', 'Email', 'Phone', 'City', 'State',
        'Pincode', 'Address', 'Items', 'Subtotal', 'Discount', 'Delivery Fee', 'COD Charge', 'Total', 'Revenue', 'Payment',
        'Payment Status', 'Coupon', 'Tracking', 'Carrier', 'User ID', 'Cancelled By', 'Cancel Reason', 'Return Status', 'Return Reason'];

    const rows = orders.map((order) => {
        const shipping = order.shipping || {};
        const itemTitles = (order.items || []).map((item) => `${item.title || 'Item'} x${item.quantity ?? 1}`);
        return [
            order.id || '', indiaDateTime(order.createdAt), order.status || '', order.orderSource || 'website',
            shipping.name || '', order.email || '', shipping.phone || '', shipping.city || '', shipping.state || '',
            shipping.pincode || '', shipping.address || '', itemTitles.join('; '),
            String(order.subtotal || 0), String(order.discountAmount || 0), String(order.deliveryFee || 0), String(order.codFee || 0), String(order.total || 0),
            String(revenueForOrder(order)), order.payment || '', order.paymentStatus || '', order.couponCode || '',
            order.trackingNumber || '', order.carrier || '', order.userId || '',
            order.status === 'cancelled' ? (order.cancelledBy || '') : '', order.cancelReason || '', order.returnStatus || '', order.returnReason || '',
        ];
    });

    const from = filters.from || 'all';
    const to = filters.to || 'all';
    // The file name says what it holds: chikit-orders-direct-orders-cancelled-by-admin-2026-12-01-to-2026-12-18
    const parts = ['chikit-orders', SOURCE_NAMES[filters.source] || 'all-orders', VIEW_NAMES[view]];
    if (filters.cancelledBy) parts.push(`cancelled-by-${filters.cancelledBy}`);
    if (filters.payment) parts.push(filters.payment === 'cod' ? 'cash-on-delivery' : 'paid-online');
    const baseName = `${parts.join('-')}-${from}-to-${to}`;

    if (format === 'pdf') return exportTablePdf(res, `${baseName}.pdf`, 'Orders Export', headers, rows);
    sendCsv(res, `${baseName}.csv`, headers, rows);
}, 'Failed to export orders'));

router.post('/orders/admin/create-direct', asyncRoute(async (req, res) => {
    requireAdmin(req);
    const body = req.body || {};
    if (!Array.isArray(body.items) || body.items.length === 0) return sendError(res, 'Add at least one item to the order', 400);

    const { items, subtotal } = await buildDirectOrderItems(body.items);

    const shipping = body.shipping && typeof body.shipping === 'object' ? body.shipping : {};
    const name = String(shipping.name || '').trim();
    const phone = String(shipping.phone || '').trim();
    if (!name || !phone) return sendError(res, 'Customer name and phone are required', 400);
    // The same rules the storefront form follows: a name is letters only, a phone number is 10 digits, a PIN code is 6 digits.
    if (!isPersonName(name)) return sendError(res, 'Customer name can have letters only (no numbers or symbols)', 400);
    if (/[^\d\s+()-]/.test(phone) || phone.replace(/\D/g, '').slice(-10).length !== 10) return sendError(res, 'Enter a valid 10-digit mobile number', 400);
    const extraAddress = validateAddress({ name, address: shipping.address || 'x', city: shipping.city || 'x', state: shipping.state || 'x', pincode: shipping.pincode || '000000', landmark: shipping.landmark, phone });
    if (shipping.city && extraAddress.city) return sendError(res, extraAddress.city, 400);
    if (shipping.state && extraAddress.state) return sendError(res, extraAddress.state, 400);
    if (shipping.pincode && extraAddress.pincode) return sendError(res, extraAddress.pincode, 400);
    const directEmail = String(body.email || shipping.email || '').trim();
    if (directEmail && !isValidEmail(directEmail)) return sendError(res, 'Enter a valid email address', 400);
    for (const [value, label, max] of [[body.trackingNumber, 'Tracking number', 100], [body.carrier, 'Carrier', 100], [body.adminNotes, 'Admin notes', 2000]]) assertText(value, label, max);

    const discountAmount = Math.max(0, Number(body.discountAmount || 0));
    const deliveryFee = Math.max(0, Number(body.deliveryFee || 0));
    if (!Number.isFinite(discountAmount) || !Number.isFinite(deliveryFee)) return sendError(res, 'Discount and delivery fee must be numbers', 400);
    if (!Number.isInteger(discountAmount) || !Number.isInteger(deliveryFee)) return sendError(res, 'Discount and delivery fee must be in whole rupees (no paise)', 400);
    if (discountAmount > subtotal) return sendError(res, 'The discount cannot be more than the items total', 400);
    if (deliveryFee > 100000) return sendError(res, 'Delivery fee looks too high', 400);
    const total = Math.round(Math.max(0, subtotal - discountAmount + deliveryFee) * 100) / 100;

    const payment = String(body.payment || 'cod').toLowerCase();
    if (!['cod', 'offline', 'pending'].includes(payment)) return sendError(res, 'Invalid payment method. Use cod, offline, or pending', 400);

    const status = body.status || 'placed';
    if (!ALLOWED_STATUSES.includes(status)) return sendError(res, 'Invalid status', 400);

    const adjustStock = (body.adjustStock ?? true) !== false;
    // An order saved already cancelled takes nothing now; reopening it takes the stock then.
    if (adjustStock && status !== 'cancelled') await decrementStockForDirectItems(items);

    const orderId = generateId('order');
    const email = String(body.email || shipping.email || '').trim();
    const now = new Date().toISOString();
    const adminNotes = String(body.adminNotes || '').trim();
    const note = String(body.statusNote || 'Direct order created by admin').trim();

    const paymentStatus = payment === 'offline' ? 'paid' : payment === 'pending' ? 'pending' : 'cod';

    const order = {
        id: orderId, orderSource: 'direct', userId: String(body.userId || '').trim(), email, items,
        subtotal, discountAmount, deliveryFee, total, status, shipping, payment, paymentStatus,
        createdAt: now, updatedAt: now, createdBy: 'admin', stockAdjusted: adjustStock ? 1 : 0,
        statusHistory: [{ status, at: now, by: 'admin', note }],
    };

    if (payment === 'offline') order.paidAt = now;
    if (adminNotes) order.adminNotes = adminNotes;
    if (String(body.trackingNumber || '').trim()) order.trackingNumber = String(body.trackingNumber).trim();
    if (String(body.carrier || '').trim()) order.carrier = String(body.carrier).trim();
    if (String(body.estimatedDelivery || '').trim()) order.estimatedDelivery = String(body.estimatedDelivery).trim();

    const created = await repo.create(order);

    if (body.sendEmail === true && email) {
        const emailEvent = status === 'confirmed' || paymentStatus === 'paid' ? 'confirmed' : 'placed';
        await dispatchOrderEmail(created, emailEvent);
    }

    sendJson(res, enrichOrder(created), 201);
}, 'Failed to create direct order'));

/** The short lists the cancel / return forms offer, and the rules around them, so the storefront and admin never drift from the server. */
router.get('/orders/reasons', asyncRoute(async (req, res) => {
    sendJson(res, { cancel: CANCEL_REASONS, adminCancel: ADMIN_CANCEL_REASONS, return: RETURN_REASONS, returnWindowDays: RETURN_WINDOW_DAYS, cancellableStatuses: CANCELLABLE_STATUSES });
}, 'Failed to load reasons'));

router.get('/orders/admin/:id', asyncRoute(async (req, res) => {
    requireAdmin(req);
    const order = await repo.getById(req.params.id);
    if (!order) return sendError(res, 'Order not found', 404);
    sendJson(res, enrichOrder(order));
}, 'Failed to fetch order'));

router.get('/orders/:id', asyncRoute(async (req, res) => {
    const own = await ownOrder(req, res);
    if (!own) return;
    sendJson(res, customerView(own.order));
}, 'Failed to fetch order'));

router.put('/orders/:id/status', asyncRoute(async (req, res) => {
    requireAdmin(req);
    const body = req.body || {};
    const status = body.status || '';
    if (!ALLOWED_STATUSES.includes(status)) return sendError(res, `Invalid status. Allowed: ${ALLOWED_STATUSES.join(', ')}`, 400);

    const existing = await repo.getById(req.params.id);
    if (!existing) return sendError(res, 'Order not found', 404);

    const prev = existing.status || '';
    const note = body.note !== undefined ? String(body.note).trim() : '';

    // An online order that is still waiting for its payment can only be cancelled: confirming or shipping it would send
    // goods that were never paid for. (Once paid it is confirmed on its own; or the customer switches it to cash on delivery.)
    if (isAwaitingPayment(existing) && status !== 'cancelled' && status !== prev) {
        return sendError(res, 'This order is still waiting for its online payment. It confirms itself once paid; you can only cancel it until then.', 400);
    }
    if (isAwaitingPayment(existing) && status === 'cancelled') {
        const picked = reasonLabel(ADMIN_CANCEL_REASONS, String(body.reason || '')) || 'Cancelled by the shop';
        const result = await paymentFlow.cancelUnpaid(existing, { by: 'admin', reason: picked, note: note || 'Cancelled by admin before payment' });
        if (!result.cancelled && result.paid) return sendError(res, 'The customer has just paid for this order, so it was confirmed instead of cancelled. Cancel it again if you still need to (the money is then refunded).', 409);
        return sendJson(res, enrichOrder(result.order));
    }

    if (prev === 'cancelled' && status !== 'cancelled') {
        if (existing.payment === 'razorpay' && existing.paymentStatus !== 'paid') return sendError(res, 'This online order was never paid, so it cannot be reopened. Ask the customer to order again.', 400);
        if (existing.payment === 'razorpay' && ['refunded', 'pending', 'processing'].includes(existing.refundStatus)) return sendError(res, 'This order\'s payment has been refunded, so it cannot be reopened.', 400);
    }
    if (!(await moveStockForStatus(existing, status))) return sendError(res, 'This order was just updated. Please refresh the page.', 409);

    const changes = buildStatusChange(existing, status, note || null, 'admin');
    if (status === 'cancelled' && prev !== 'cancelled') {
        changes.cancelledBy = 'admin';
        const picked = reasonLabel(ADMIN_CANCEL_REASONS, String(body.reason || ''));
        if (picked) changes.cancelReason = picked;
        if (note) changes.cancelNote = note.slice(0, 500);
    }
    let updated = await repo.update(req.params.id, changes);
    if (updated && prev !== status) await dispatchOrderEmail(updated, status, prev);
    // A paid online order that the shop cancels gets its money back straight away (body.refund: false to refund by hand).
    if (updated && status === 'cancelled' && prev !== 'cancelled' && body.refund !== false) updated = await refundIfPaidOnline(updated, 'Order cancelled by the shop', 'admin');

    if (!updated) return sendError(res, 'Order not found', 404);
    sendJson(res, enrichOrder(updated));
}, 'Failed to update order'));

router.put('/orders/:id/details', asyncRoute(async (req, res) => {
    requireAdmin(req);
    const existing = await repo.getById(req.params.id);
    if (!existing) return sendError(res, 'Order not found', 404);

    const body = req.body || {};
    const changes = { updatedAt: new Date().toISOString() };
    // The customer sees the courier, tracking number and expected date, so each is checked before it is saved.
    for (const [key, label, max] of [['trackingNumber', 'Tracking number', 100], ['carrier', 'Courier name', 100], ['estimatedDelivery', 'Expected delivery date', 20], ['adminNotes', 'Notes', 2000]]) {
        if (!(key in body)) continue;
        assertText(body[key] ?? '', label, max);
        changes[key] = String(body[key] ?? '').trim();
    }
    if (changes.trackingNumber && !/^[A-Za-z0-9 ._/#-]+$/.test(changes.trackingNumber)) return sendError(res, 'A tracking number can have letters, numbers, spaces and . _ / # - only', 400);
    if (changes.estimatedDelivery && !(/^\d{4}-\d{2}-\d{2}$/.test(changes.estimatedDelivery) && !Number.isNaN(Date.parse(changes.estimatedDelivery)))) return sendError(res, 'Choose the expected delivery date from the calendar', 400);

    const updated = await repo.update(req.params.id, changes);
    if (!updated) return sendError(res, 'Order not found', 404);
    sendJson(res, enrichOrder(updated));
}, 'Failed to update order details'));

router.post('/orders/admin/bulk-status', asyncRoute(async (req, res) => {
    requireAdmin(req);
    const body = req.body || {};
    const ids = Array.isArray(body.ids) ? body.ids : [];
    const status = body.status || '';
    const note = body.note !== undefined ? String(body.note).trim() : '';

    if (ids.length === 0) return sendError(res, 'ids array is required', 400);
    if (!ALLOWED_STATUSES.includes(status)) return sendError(res, 'Invalid status', 400);
    // Cancelling several orders at once still records why: one reason from the shop's own list, applied to every order.
    const bulkReason = status === 'cancelled' ? reasonLabel(ADMIN_CANCEL_REASONS, String(body.reason || '')) : null;
    if (status === 'cancelled' && !bulkReason) return sendError(res, 'Choose why these orders are being cancelled', 400);

    const updated = [];
    const skipped = [];
    for (const rawId of ids) {
        const id = String(rawId);
        const existing = await repo.getById(id);
        if (!existing) continue;

        const prev = existing.status || '';
        if (isAwaitingPayment(existing)) {
            if (status !== 'cancelled') { skipped.push({ id, error: 'Still waiting for its online payment' }); continue; }
            const result = await paymentFlow.cancelUnpaid(existing, { by: 'admin', reason: bulkReason || 'Cancelled by the shop', note: note || 'Bulk update' });
            if (result.cancelled) updated.push(enrichOrder(result.order));
            else skipped.push({ id, error: result.paid ? 'The customer has just paid; it was confirmed instead' : 'Could not cancel' });
            continue;
        }
        if (prev === 'cancelled' && status !== 'cancelled' && existing.payment === 'razorpay' && (existing.paymentStatus !== 'paid' || ['refunded', 'pending', 'processing'].includes(existing.refundStatus))) {
            skipped.push({ id, error: 'An unpaid or refunded online order cannot be reopened' });
            continue;
        }
        try {
            if (!(await moveStockForStatus(existing, status))) { skipped.push({ id, error: 'This order was just updated. Please refresh the page.' }); continue; }
        } catch (err) {
            if (err instanceof HttpError) { skipped.push({ id, error: err.message }); continue; }
            throw err;
        }

        const changes = buildStatusChange(existing, status, note || 'Bulk update', 'admin');
        if (status === 'cancelled' && prev !== 'cancelled') {
            changes.cancelledBy = 'admin';
            if (bulkReason) changes.cancelReason = bulkReason;
            if (note && note !== 'Bulk update') changes.cancelNote = note.slice(0, 500);
        }
        let result = await repo.update(id, changes);
        if (result) {
            if (prev !== status) await dispatchOrderEmail(result, status, prev);
            if (status === 'cancelled' && prev !== 'cancelled') result = await refundIfPaidOnline(result, 'Order cancelled by the shop', 'admin');
            updated.push(enrichOrder(result));
        }
    }

    sendJson(res, { updated: updated.length, orders: updated, skipped });
}, 'Failed to bulk update orders'));

router.post('/orders/admin/bulk-refund', asyncRoute(async (req, res) => {
    requireAdmin(req);
    const body = req.body || {};
    const ids = Array.isArray(body.ids) ? body.ids : [];
    const note = String(body.note || 'Refund processed').trim();

    if (ids.length === 0) return sendError(res, 'ids array is required', 400);

    const updated = [];
    const failed = [];
    for (const rawId of ids) {
        const id = String(rawId);
        let existing = await repo.getById(id);
        if (!existing) continue;
        if (existing.refundStatus === 'refunded') { updated.push(enrichOrder(existing)); continue; }
        if (existing.payment === 'razorpay' && existing.paymentStatus !== 'paid') { failed.push({ id, error: 'This online order was never paid, so there is nothing to refund' }); continue; }

        // Paid online: the money goes back through Razorpay; the order is then marked returned (unless already cancelled/returned).
        if (existing.payment === 'razorpay') {
            try {
                existing = await paymentFlow.refundOrder(existing, { reason: note, by: 'admin' });
            } catch (err) {
                failed.push({ id, error: err.message });
                continue;
            }
            if (!['cancelled', 'returned'].includes(existing.status || '')) existing = await repo.update(id, buildStatusChange(existing, 'returned', note, 'admin'));
            updated.push(enrichOrder(existing));
            continue;
        }

        let changes = { refundStatus: 'refunded', refundedAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
        const current = existing.status || '';
        if (!['cancelled', 'returned'].includes(current)) {
            changes = { ...changes, ...buildStatusChange(existing, 'returned', note, 'admin') };
        } else {
            changes.adminNotes = appendAdminNote(existing, note);
        }

        const result = await repo.update(id, changes);
        if (result) updated.push(enrichOrder(result));
    }

    sendJson(res, { updated: updated.length, orders: updated, failed });
}, 'Failed to process refunds'));

/** Admin: refund one order paid online, through Razorpay (full amount). */
router.post('/orders/admin/:id/refund', asyncRoute(async (req, res) => {
    requireAdmin(req);
    const order = await repo.getById(req.params.id);
    if (!order) return sendError(res, 'Order not found', 404);
    const reason = String(req.body?.note || 'Refund by the shop').trim().slice(0, 200) || 'Refund by the shop';
    try {
        sendJson(res, enrichOrder(await paymentFlow.refundOrder(order, { reason, by: 'admin' })));
    } catch (err) {
        sendError(res, err.message, 400);
    }
}, 'Failed to refund order'));

/** Admin: ask Razorpay how an online order's payment stands right now (confirms it if the money did arrive). */
router.post('/orders/admin/:id/check-payment', asyncRoute(async (req, res) => {
    requireAdmin(req);
    const order = await repo.getById(req.params.id);
    if (!order) return sendError(res, 'Order not found', 404);
    if (order.payment !== 'razorpay') return sendError(res, 'This order is not paid online', 400);
    const result = await paymentFlow.reconcile(order);
    sendJson(res, { state: result.state, error: result.error || null, order: enrichOrder(result.order || order) });
}, 'Failed to check payment'));

/**
 * The checkout reports a successful payment. The signature proves it came from Razorpay for this order; the order is then
 * confirmed once (the webhook may have done it already). If the order had stopped waiting (cancelled, or the hold ran out),
 * the money is refunded automatically and the customer is told.
 */
router.post('/orders/verify-payment', asyncRoute(async (req, res) => {
    const payload = await requireCustomer(req);
    const body = req.body || {};
    const orderId = String(body.orderId || '');
    const razorpayOrderId = String(body.razorpayOrderId || body.razorpay_order_id || '');
    const razorpayPaymentId = String(body.razorpayPaymentId || body.razorpay_payment_id || '');
    const razorpaySignature = String(body.razorpaySignature || body.razorpay_signature || '');

    if (!orderId || !razorpayOrderId || !razorpayPaymentId || !razorpaySignature) return sendError(res, 'Missing payment verification fields', 400);

    const order = await repo.getById(orderId);
    if (!order || order.userId !== payload.userId) return sendError(res, 'Order not found', 404);
    if (!order.razorpayOrderId) return sendError(res, 'Order is not a Razorpay payment', 400);
    if (order.razorpayOrderId !== razorpayOrderId) return sendError(res, 'Razorpay order mismatch', 400);
    if (!razorpay.verifyPaymentSignature(razorpayOrderId, razorpayPaymentId, razorpaySignature)) return sendError(res, 'Invalid payment signature', 400);

    const updated = await paymentFlow.markPaid(order, { paymentId: razorpayPaymentId, signature: razorpaySignature, analytics: body.analytics, userId: payload.userId, via: 'checkout' });
    if (updated && (updated.status === 'cancelled' || updated.payment !== 'razorpay')) {
        return sendJson(res, {
            error: updated.payment !== 'razorpay'
                ? 'This order was already switched to Cash on Delivery, so your online payment is being refunded. It reaches your account in 5 to 7 working days.'
                : 'This order had already been cancelled, so your payment is being refunded. It reaches your account in 5 to 7 working days.',
            code: 'PAYMENT_REFUNDED', order: customerView(updated),
        }, 409);
    }
    sendJson(res, customerView(updated));
}, 'Failed to verify payment'));

/**
 * Razorpay's server-to-server notice (Dashboard → Settings → Webhooks → https://<site>/api/webhooks/razorpay). Handles
 * payment.authorized / payment.captured / order.paid (confirm), payment.failed (remember why), and refund.* (refund state).
 * A 500 makes Razorpay send it again later, which is what we want when the database is briefly unavailable.
 */
router.post('/webhooks/razorpay', asyncRoute(async (req, res) => {
    const rawBody = req.rawBody ? req.rawBody.toString('utf8') : '';
    const signature = req.headers['x-razorpay-signature'] || '';

    if (!razorpay.isWebhookConfigured()) return sendJson(res, { ok: true, skipped: 'webhook not configured' });
    if (!razorpay.verifyWebhookSignature(rawBody, String(signature))) return sendError(res, 'Invalid webhook signature', 400);

    let payload;
    try {
        payload = JSON.parse(rawBody);
    } catch {
        return sendError(res, 'Invalid payload', 400);
    }
    if (!payload || typeof payload !== 'object') return sendError(res, 'Invalid payload', 400);

    try {
        const note = await paymentFlow.handleWebhook(String(payload.event || ''), payload);
        sendJson(res, { ok: true, note });
    } catch (err) {
        console.error('[payments] webhook failed:', err.message);
        sendError(res, 'Failed to process webhook', 500);
    }
}, 'Failed to process webhook'));

// ── Paying for an order that is waiting for its online payment ─────────

/** Try again: reopens Razorpay for the same order (same amount, same Razorpay order, so it can never be paid twice over). */
router.post('/orders/:id/pay', asyncRoute(async (req, res) => {
    const own = await ownOrder(req, res);
    if (!own) return;
    let { order } = own;
    if (!(await checkRateLimit(`pay-${order.id}`, 20, 900))) return sendError(res, 'Too many payment attempts. Please wait a few minutes.', 429);
    if (order.paymentStatus === 'paid' && order.status !== 'cancelled') return sendJson(res, { paid: true, order: customerView(order) });
    if (!isAwaitingPayment(order)) return sendError(res, order.status === 'cancelled' ? 'This order was cancelled, so it can no longer be paid. Please place it again from your bag.' : 'This order is not waiting for an online payment.', 400);
    if (!razorpay.isRazorpayConfigured()) return sendError(res, 'Online payment is temporarily unavailable. You can switch this order to Cash on Delivery.', 503);

    // Money may already be on its way (a UPI app finishing late): check before opening a second payment.
    const check = await paymentFlow.reconcile(order);
    if (check.state === 'paid') return sendJson(res, { paid: true, order: customerView(check.order) });
    order = check.order || order;
    if (paymentDeadline(order).getTime() <= Date.now()) {
        const closed = await paymentFlow.cancelUnpaid(order, { by: 'system', reason: 'Payment not completed', email: 'payment_failed', note: `No payment within ${paymentWindowMinutes()} minutes, so the order was cancelled and its items released.` });
        if (closed.paid) return sendJson(res, { paid: true, order: customerView(closed.order) });
        return sendError(res, 'The time to pay for this order has run out, so it was cancelled and its items released. Please place it again from your bag.', 410);
    }
    order = await repo.update(order.id, { paymentAttempts: (order.paymentAttempts || 1) + 1, updatedAt: new Date().toISOString() });
    sendJson(res, {
        paid: false,
        order: customerView(order),
        razorpay: { keyId: razorpay.publicKeyId(), orderId: order.razorpayOrderId, amount: order.razorpayAmount ?? Math.round(order.total * 100), currency: 'INR' },
    });
}, 'Failed to start the payment'));

/** The Razorpay window reported a failed try. The order keeps waiting; the reason is shown on the order page and in the admin. */
router.post('/orders/:id/payment-failed', asyncRoute(async (req, res) => {
    const own = await ownOrder(req, res);
    if (!own) return;
    const err = req.body?.error && typeof req.body.error === 'object' ? req.body.error : {};
    const paymentId = String(err.metadata?.payment_id || req.body?.paymentId || '').slice(0, 100) || null;
    const updated = await paymentFlow.recordFailure(own.order, { description: String(err.description || '').slice(0, 250), reason: String(err.reason || '').slice(0, 100) }, paymentId);
    sendJson(res, customerView(updated));
}, 'Failed to record the payment'));

/** After the Razorpay window closes without a success: ask Razorpay whether the money arrived anyway. */
router.post('/orders/:id/check-payment', asyncRoute(async (req, res) => {
    const own = await ownOrder(req, res);
    if (!own) return;
    if (!(await checkRateLimit(`paycheck-${own.order.id}`, 30, 600))) return sendError(res, 'Please wait a moment and try again.', 429);
    const result = await paymentFlow.reconcile(own.order);
    sendJson(res, { state: result.state, order: customerView(result.order || own.order) });
}, 'Failed to check the payment'));

/** Pay on delivery instead: an unpaid online order becomes a Cash on Delivery order (when the shop and every item allow it). */
router.post('/orders/:id/pay-on-delivery', asyncRoute(async (req, res) => {
    const own = await ownOrder(req, res);
    if (!own) return;
    const check = await paymentFlow.reconcile(own.order);
    if (check.state === 'paid') return sendJson(res, customerView(check.order));
    const order = check.order || own.order;
    if (!isAwaitingPayment(order)) return sendError(res, order.status === 'cancelled' ? 'This order was cancelled, so it can no longer be changed.' : 'This order is not waiting for an online payment.', 400);
    await validatePaymentMethod('cod', order.items || []);

    const now = new Date().toISOString();
    // Cash on delivery carries its own small charge, which an online order did not have: it joins the total here.
    const codFee = (await couponService.deliverySettings()).codFee;
    const won = await repo.updateIf(order.id, { payment: 'razorpay', paymentStatus: 'pending', status: 'placed' }, { payment: 'cod', paymentStatus: 'cod', codFee, total: round2(Number(order.total || 0) + codFee), updatedAt: now });
    if (!won) return sendJson(res, customerView(await repo.getById(order.id)));
    const updated = await repo.update(order.id, {
        paymentError: null,
        statusHistory: [...(order.statusHistory ?? []), { status: 'payment_changed', at: now, by: 'customer', note: 'Switched to Cash on Delivery' }],
    });
    await trackPurchase(updated, req.body?.analytics, own.payload.userId);
    await dispatchOrderEmail(updated, 'placed');
    sendJson(res, customerView(updated));
}, 'Failed to switch to Cash on Delivery'));

// ── Guest order tracking ────────────────────────────────────────────────
// Public lookup for customers who ordered without signing in (or lost access): they must supply the order id
// AND the email or phone number used on the order. Rate-limited, and every failure returns the same generic
// 404 so the endpoint can't be used to discover which order ids exist.

const digitsOnly = (value) => String(value ?? '').replace(/\D/g, '');
const last10 = (value) => digitsOnly(value).slice(-10);

function publicTrackingView(order) {
    const o = enrichOrder(order);
    return {
        id: o.id,
        status: o.status,
        statusHistory: (o.statusHistory ?? []).map((h) => ({ status: h.status, at: h.at })),
        createdAt: o.createdAt,
        updatedAt: o.updatedAt,
        payment: o.payment,
        paymentStatus: o.paymentStatus,
        subtotal: o.subtotal,
        discountAmount: o.discountAmount,
        deliveryFee: o.deliveryFee,
        codFee: o.codFee,
        couponCode: o.couponCode,
        couponType: o.couponType,
        total: o.total,
        trackingNumber: o.trackingNumber || '',
        carrier: o.carrier || '',
        estimatedDelivery: o.estimatedDelivery || '',
        items: (o.items ?? []).map((i) => ({ title: i.title, image: i.image, quantity: i.quantity, price: i.price, variantLabel: i.variantLabel })),
        shipping: { city: o.shipping?.city ?? '', state: o.shipping?.state ?? '', pincode: o.shipping?.pincode ?? '' },
    };
}

router.post('/orders/track', asyncRoute(async (req, res) => {
    const ip = String(req.ip || req.socket?.remoteAddress || 'unknown');
    if (!(await checkRateLimit(`track-${ip}`, 10, 900))) return sendError(res, 'Too many attempts. Please try again in a few minutes.', 429);

    const orderId = String(req.body?.orderId ?? '').trim().replace(/^#/, '');
    const contact = String(req.body?.contact ?? '').trim();
    if (!orderId || !contact) return sendError(res, 'Enter your order ID and the email or phone number used on the order.', 400);

    const notFound = () => sendError(res, "We couldn't find an order matching those details. Check the order ID and the email or phone number you used.", 404);
    const order = await repo.getById(orderId);
    if (!order) return notFound();

    const emailMatch = contact.includes('@') && String(order.email ?? '').toLowerCase().trim() === contact.toLowerCase();
    const phoneMatch = !contact.includes('@') && last10(contact).length === 10 && last10(order.shipping?.phone) === last10(contact);
    if (!emailMatch && !phoneMatch) return notFound();

    sendJson(res, publicTrackingView(order));
}, 'Failed to look up order'));

/** Reads { reason, note } from a request: a known reason id, and a note that "Other" must have. Returns { label, note }. */
function readReason(body, list) {
    const label = reasonLabel(list, String(body?.reason || ''));
    if (!label) throw new HttpError('Please choose a reason.', 400);
    const note = String(body?.note || '').trim().slice(0, 500);
    if (body.reason === 'other' && note.length < 3) throw new HttpError('Please tell us a little more about the reason.', 400);
    return { label, note };
}

function deliveredAt(order) {
    const entries = (order.statusHistory ?? []).filter((h) => h.status === 'delivered');
    return entries.length > 0 ? entries[entries.length - 1].at : order.updatedAt;
}

/** A customer cancels their own order, before it ships. Stock and the coupon come back; an online payment is flagged for refund. */
router.post('/orders/:id/cancel', asyncRoute(async (req, res) => {
    const payload = await requireCustomer(req);
    const order = await repo.getById(req.params.id);
    if (!order || order.userId !== payload.userId) return sendError(res, 'Order not found', 404);
    if (order.status === 'cancelled') return sendError(res, 'This order is already cancelled.', 400);
    if (!CANCELLABLE_STATUSES.includes(order.status)) return sendError(res, 'This order has already been shipped, so it can no longer be cancelled. You can ask for a return after it is delivered.', 400);
    const { label, note } = readReason(req.body, CANCEL_REASONS);

    // Not paid yet: Razorpay is asked first (a late payment confirms the order instead), then stock and coupon go back.
    if (isAwaitingPayment(order)) {
        const result = await paymentFlow.cancelUnpaid(order, { by: 'customer', reason: label, note: `Cancelled by the customer: ${label}${note ? ` (${note})` : ''}` });
        if (!result.cancelled && result.paid) return sendError(res, 'Your payment for this order has just come through, so it is confirmed. You can still cancel it from this page; the money is then refunded.', 409);
        if (result.cancelled && note) await repo.update(order.id, { cancelNote: note });
        return sendJson(res, customerView(await repo.getById(order.id)));
    }

    // One cancel only: two taps (or two tabs) at the same moment must not put the stock back twice.
    const now = new Date().toISOString();
    if (!(await repo.updateIf(order.id, { status: order.status }, { status: 'cancelled', cancelledAt: now, updatedAt: now }))) {
        return sendError(res, 'This order was just updated. Please refresh the page.', 409);
    }
    await restoreStockForOrder(order);
    await releaseCouponForOrder(order);
    const changes = buildStatusChange(order, 'cancelled', `Cancelled by the customer: ${label}${note ? ` (${note})` : ''}`, 'customer');
    changes.cancelReason = label;
    changes.cancelNote = note || null;
    changes.cancelledBy = 'customer';
    let updated = await repo.update(order.id, changes);
    if (updated) await dispatchOrderEmail(updated, 'cancelled', order.status);
    // Paid online: the refund goes back to the same card / UPI / bank account, automatically.
    updated = await refundIfPaidOnline(updated, `Cancelled by the customer: ${label}`, 'customer');
    sendJson(res, customerView(updated));
}, 'Failed to cancel order'));

/** A customer asks to return a delivered order (within the return window). The shop then approves or declines it in Admin. */
router.post('/orders/:id/return', asyncRoute(async (req, res) => {
    const payload = await requireCustomer(req);
    const order = await repo.getById(req.params.id);
    if (!order || order.userId !== payload.userId) return sendError(res, 'Order not found', 404);
    if (order.status !== 'delivered') return sendError(res, 'A return can be asked for once the order is delivered.', 400);
    if (order.returnStatus) return sendError(res, 'A return has already been requested for this order.', 400);
    const since = deliveredAt(order);
    if (since && Date.now() - new Date(since).getTime() > RETURN_WINDOW_DAYS * 86_400_000) {
        return sendError(res, `The ${RETURN_WINDOW_DAYS}-day return window for this order has passed.`, 400);
    }
    const { label, note } = readReason(req.body, RETURN_REASONS);

    const now = new Date().toISOString();
    const history = [...(order.statusHistory ?? []), { status: 'return_requested', at: now, by: 'customer', note: `${label}${note ? ` (${note})` : ''}` }];
    const updated = await repo.update(order.id, {
        returnStatus: 'requested', returnReason: label, returnNote: note || null, returnRequestedAt: now, statusHistory: history, updatedAt: now,
    });
    sendJson(res, customerView(updated));
}, 'Failed to request return'));

/** Admin answers a return request: approve, decline (with a reason for the customer), or mark the parcel received (the order becomes Returned). */
router.put('/orders/:id/return', asyncRoute(async (req, res) => {
    requireAdmin(req);
    const existing = await repo.getById(req.params.id);
    if (!existing) return sendError(res, 'Order not found', 404);
    if (!existing.returnStatus) return sendError(res, 'No return was requested for this order.', 400);
    const action = String(req.body?.action || '');
    const note = String(req.body?.note || '').trim().slice(0, 500);
    const next = { approve: 'approved', reject: 'rejected', received: 'received' }[action];
    if (!next) return sendError(res, 'action must be approve, reject or received', 400);
    if (next === 'rejected' && note.length < 3) return sendError(res, 'Please tell the customer why the return is declined.', 400);

    const now = new Date().toISOString();
    const history = [...(existing.statusHistory ?? []), { status: `return_${next}`, at: now, by: 'admin', note }];
    const changes = { returnStatus: next, returnResolvedAt: now, statusHistory: history, updatedAt: now };
    if (next === 'received') {
        Object.assign(changes, buildStatusChange({ ...existing, statusHistory: history }, 'returned', note || 'Return received', 'admin'));
    }
    let updated = await repo.update(existing.id, changes);
    // The returned parcel is in: an online payment is refunded straight away (cash orders are refunded by the shop as before).
    if (next === 'received') updated = await refundIfPaidOnline(updated, 'Return received', 'admin');
    sendJson(res, enrichOrder(updated));
}, 'Failed to update return'));

router.post('/orders/cancel-pending', asyncRoute(async (req, res) => {
    const payload = await requireCustomer(req);
    const orderId = String(req.body?.orderId || '');
    if (!orderId) return sendError(res, 'orderId is required', 400);

    const order = await repo.getById(orderId);
    if (!order || order.userId !== payload.userId) return sendError(res, 'Order not found', 404);
    if (order.payment !== 'razorpay') return sendError(res, 'Only pending online payments can be cancelled this way', 400);
    if (order.paymentStatus === 'paid') return sendError(res, 'Payment already completed', 400);
    if (order.status === 'cancelled') return sendJson(res, customerView(order));

    const result = await paymentFlow.cancelUnpaid(order, { by: 'customer', reason: 'Payment not completed', note: 'Cancelled by the customer before paying' });
    if (!result.cancelled && result.paid) return sendJson(res, { error: 'Your payment has just come through, so this order is confirmed.', code: 'ALREADY_PAID', order: customerView(result.order) }, 409);
    sendJson(res, customerView(result.order));
}, 'Failed to cancel order'));

// "What will this bag cost?" for the checkout page: the same figures an order would be charged. Nothing is saved.
router.post('/orders/quote', asyncRoute(async (req, res) => {
    const ip = String(req.ip || req.socket?.remoteAddress || 'unknown');
    if (!(await checkRateLimit(`quote-${ip}`, 600, 600))) return sendError(res, 'Too many requests. Please try again in a few minutes.', 429);
    const body = req.body || {};
    if (!Array.isArray(body.items) || body.items.length === 0) return sendError(res, 'Your bag is empty', 400);
    if (body.items.length > 100) return sendError(res, 'There are too many items in your bag', 400);
    const payload = optionalCustomer(req);
    const userId = payload ? String(payload.userId || '') : '';
    const payment = String(body.payment || '').toLowerCase();
    sendJson(res, quoteView(await priceBag(body, userId, { phone: String(body.phone || ''), payment }, payment)));
}, 'Failed to price your bag'));

/**
 * Prices the bag, reserves the coupon and stock, and saves a website order. Returns { created } or { refusal: { status, body } };
 * a refused bag or coupon throws. Callers run it one at a time for requests that could claim the same thing (lib/orderGate.js).
 */
async function saveWebsiteOrder({ body, payload, payment, shipping, customerEmail }) {
    // The delivery number counts too: a first-order coupon is not given again to a new account that delivers to a number which has ordered before.
    const bag = await priceBag(body, payload.userId || '', { phone: String(shipping.phone || ''), email: String(body.customerEmail || shipping.email || ''), payment }, payment);
    await validatePaymentMethod(payment, bag.items);
    await requireVerifiedEmail(payload.userId || '');
    await requireVerifiedPhone(payload.userId || '', String(shipping.phone || ''));
    if (bag.couponError) throw new HttpError(bag.couponError, 400);

    const { items, subtotal, couponCode, couponRecord, couponType, discountAmount, deliveryFee, codFee, deliverySaved, total } = bag;
    // The storefront sends the total it showed. If a price changed since (an offer ended, the shop edited a price), the shopper
    // is shown the new figures and asked to confirm, instead of being charged an amount they never saw.
    const expected = Number(body.expectedTotal);
    if (body.expectedTotal !== undefined && body.expectedTotal !== null && Number.isFinite(expected) && Math.abs(expected - total) >= 0.01) {
        return { refusal: { status: 409, body: { error: `A price in your bag has changed. The total is now ₹${new Intl.NumberFormat('en-IN').format(total)}. Please check your bag and place the order again.`, code: 'PRICE_CHANGED', quote: quoteView(bag) } } };
    }

    // Reserve coupon usage atomically BEFORE touching stock, closes the race where two
    // concurrent checkouts both pass validate()'s now-stale usage_count read.
    if (couponRecord && !(await couponService.recordUsage(String(couponRecord.id)))) {
        throw new HttpError('This coupon just reached its usage limit. Please remove it and try again.', 400);
    }

    try {
        await decrementStock(items);
    } catch (err) {
        if (couponRecord) await couponService.releaseUsage(String(couponRecord.id));
        throw err;
    }

    const orderId = generateId('order');
    const now = new Date().toISOString();

    const order = {
        id: orderId, orderSource: 'website', userId: payload.userId, email: customerEmail || (payload.email || ''),
        items, subtotal, discountAmount, deliveryFee, codFee, total, status: 'placed', shipping, payment,
        paymentStatus: payment === 'cod' ? 'cod' : 'pending', createdAt: now, updatedAt: now,
        statusHistory: [{ status: 'placed', at: now, by: 'system', note: 'Order placed' }],
    };

    if (couponRecord) {
        order.couponCode = couponRecord.code || couponCode;
        order.couponId = String(couponRecord.id || '');
        order.couponType = couponType;
        if (deliverySaved > 0) order.deliverySaved = deliverySaved;
    }

    if (payment === 'razorpay') {
        try {
            const amountPaise = Math.round(total * 100);
            const rp = await razorpay.createRazorpayOrder(amountPaise, orderId, { order_id: orderId, email: payload.email || '' });
            order.razorpayOrderId = rp.id;
            order.razorpayAmount = rp.amount;
            // The order (and its stock) is held this long for the payment; after that it is cancelled (lib/onlinePayments.js).
            order.paymentExpiresAt = new Date(Date.now() + paymentWindowMinutes() * 60000).toISOString();
            order.paymentAttempts = 1;
        } catch (err) {
            await restoreStockItems(items);
            if (couponRecord) await couponService.releaseUsage(String(couponRecord.id));
            console.error(`[payments] could not start a Razorpay order for ${orderId}: ${err.message}`);
            return { refusal: { status: 502, body: { error: 'We could not start the online payment just now. Please try again, or choose Cash on Delivery.' } } };
        }
    }

    let created;
    try {
        created = await repo.create(order);
    } catch (err) {
        await restoreStockItems(items);
        if (couponRecord) await couponService.releaseUsage(String(couponRecord.id));
        throw err;
    }
    return { created };
}

router.post('/orders', asyncRoute(async (req, res) => {
    const payload = await requireCustomer(req);
    const body = req.body || {};
    // The shopper can see this (a bag emptied in another tab), so it is said in their words.
    if (!Array.isArray(body.items) || body.items.length === 0) return sendError(res, 'Your bag is empty', 400);

    const payment = String(body.payment || 'cod').toLowerCase();
    if (!['cod', 'razorpay'].includes(payment)) return sendError(res, 'Invalid payment method', 400);

    // A delivery address is mandatory: the storefront form enforces it, but the server must too (an order with no
    // address, phone or PIN code can never be delivered).
    const shippingInput = body.shipping && typeof body.shipping === 'object' && !Array.isArray(body.shipping) ? body.shipping : {};
    const addressErrors = validateAddress(shippingInput);
    if (String(shippingInput.phone || '').replace(/\D/g, '').length < 10) addressErrors.phone = 'Enter a valid 10-digit mobile number';
    const firstAddressError = Object.values(addressErrors)[0];
    if (firstAddressError) return sendError(res, firstAddressError, 400);

    const shipping = body.shipping && typeof body.shipping === 'object' ? body.shipping : {};
    // The receipt and every status update go to this address, so a mistyped one is refused before anything is reserved.
    const customerEmail = String(body.customerEmail || shipping.email || payload.email || '').trim();
    if (customerEmail && !isValidEmail(customerEmail)) return sendError(res, 'Enter a valid email address', 400);
    if (!(await checkRateLimit(`order-${payload.userId}`, 30, 600))) return sendError(res, 'Too many orders in a short time. Please wait a few minutes.', 429);

    // A repeat only gets the earlier order back while that order is still the same attempt: waiting for its payment, or made
    // moments ago (a double tap, a lost answer). Once it is paid, switched to cash or older, the same bag is a new order.
    const RETRY_WINDOW_MS = 2 * 60 * 1000;
    const isStillThatAttempt = (earlier) => isAwaitingPayment(earlier) || Date.now() - new Date(earlier.createdAt || 0).getTime() < RETRY_WINDOW_MS;

    // The storefront names each checkout, so the same one sent twice (a double tap, a retry after the answer was lost)
    // returns the order already made. The contents are compared too: a changed bag is a new order.
    const checkoutKey = typeof body.checkoutRef === 'string' && /^[A-Za-z0-9-]{8,64}$/.test(body.checkoutRef) ? `${payload.userId}:${body.checkoutRef}` : '';
    const fingerprint = JSON.stringify([body.items, body.couponCode || '', payment, body.expectedTotal ?? null, shipping]);

    // Requests that could claim the same coupon or the same "first order" take turns, until the order is saved.
    const phone = String(shipping.phone || '').replace(/\D/g, '').slice(-10);
    const outcome = await oneAtATime([`customer:${payload.userId}`, `phone:${phone}`, `mail:${customerEmail.toLowerCase()}`], async () => {
        const earlierId = earlierOrderId(checkoutKey, fingerprint);
        const earlier = earlierId ? await repo.getById(earlierId) : null;
        if (earlier && earlier.status !== 'cancelled' && isStillThatAttempt(earlier)) return { repeat: earlier };
        const saved = await saveWebsiteOrder({ body, payload, payment, shipping, customerEmail });
        if (saved.created) rememberOrder(checkoutKey, fingerprint, saved.created.id);
        return saved;
    });
    if (outcome.repeat) return sendJson(res, { ...customerView(outcome.repeat), ...(isAwaitingPayment(outcome.repeat) ? { razorpayKeyId: razorpay.publicKeyId() } : {}) });
    if (outcome.refusal) return res.status(outcome.refusal.status).json(outcome.refusal.body);
    const { created } = outcome;

    // Best-effort convenience sync, must never turn a successfully placed order into a failure response.
    try {
        const addressBook = body.addressBook && typeof body.addressBook === 'object' ? body.addressBook : {};
        await addressBookHelper.syncFromCheckout(String(payload.userId || ''), shipping, addressBook);
    } catch {
        // ignore
    }

    // Online payments count as a sale only once the payment is verified (see verify-payment); cash on delivery counts now.
    if (payment !== 'razorpay') await trackPurchase(created, body.analytics, payload.userId);

    if (payment !== 'razorpay') await dispatchOrderEmail(created, 'placed');

    const response = customerView(created);
    if (payment === 'razorpay') response.razorpayKeyId = razorpay.publicKeyId();

    sendJson(res, response, 201);
}, 'Failed to create order'));

export default router;
