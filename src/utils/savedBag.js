/**
 * The bag, wishlist and coupon code are kept in the browser. Old versions, half-written values or hand edits must never
 * blank the shop, so whatever is read back is checked and anything unusable is left out.
 */
const usableProduct = (p) => Boolean(p) && typeof p === 'object' && typeof p.id === 'string' && p.id !== '';
const withImages = (p) => ({ ...p, title: String(p.title ?? ''), images: Array.isArray(p.images) ? p.images : [] });

/** The most one saved line can hold: a Buy 1 Get 1 line counts the free units too. */
const lineMax = (product) => (product.bundleId ? 99 : product.offerKind === 'bogo' ? 18 : 9);

export function sanitizeBag(value) {
    if (!Array.isArray(value)) return [];
    const lines = [];
    for (const item of value) {
        const product = item?.product;
        const price = Number(product?.price);
        if (!usableProduct(product) || !Number.isFinite(price) || price < 0) continue;
        let quantity = Math.min(Math.floor(Number(item.quantity)), lineMax(product));
        if (product.offerKind === 'bogo') quantity -= quantity % 2; // whole pairs only
        if (!(quantity >= 1)) continue;
        lines.push({ ...item, product: withImages(product), quantity });
    }
    return lines;
}

export const sanitizeWishlist = (value) => (Array.isArray(value) ? value.filter(usableProduct).map(withImages) : []);

export const sanitizeCouponCode = (value) => (typeof value === 'string' && /^[A-Z0-9_-]{0,40}$/.test(value) ? value : '');
