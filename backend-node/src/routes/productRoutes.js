import { Router } from 'express';
import { requireAdmin } from '../lib/auth.js';
import { asyncRoute, sendJson, sendError, HttpError } from '../lib/response.js';
import { generateId } from '../lib/db.js';
import { assertImageUrl, assertRupees, assertText, assertWhole } from '../lib/validate.js';
import { ProductRepository } from '../repositories/productRepository.js';

const router = Router();
const repo = new ProductRepository();

const REQUIRED = { title: 'Product name', price: 'Selling price', originalPrice: 'MRP', category: 'Category', description: 'Description', stock: 'Stock' };
const MAX_RUPEES = 1000000;

/**
 * Checks a product before it is saved (all fields when creating, only the ones sent when updating). The admin form
 * checks the same things, but the API must not rely on it: a price of "abc" used to end in a 500, a hidden draft could
 * be saved with a negative price or stock, and MySQL (not in strict mode) silently cut text that was too long.
 */
function validateProduct(body, creating) {
    if (creating) {
        for (const [field, label] of Object.entries(REQUIRED)) {
            const v = body[field];
            if (v === undefined || v === null || v === '') throw new HttpError(`${label} is required`, 400);
        }
        if (!Array.isArray(body.images) || body.images.length < 1) throw new HttpError('Add at least one photo', 400);
    }
    if ('title' in body) assertText(body.title, 'Product name', 500, { required: true });
    if ('description' in body) assertText(body.description, 'Description', 20000);
    if ('category' in body) assertText(body.category, 'Category', 64, { required: true });
    if ('series' in body) assertText(body.series ?? '', 'Series', 120);
    if ('price' in body) assertRupees(body.price, 'Selling price', { max: MAX_RUPEES });
    if ('originalPrice' in body) assertRupees(body.originalPrice, 'MRP', { max: MAX_RUPEES });
    if ('stock' in body) assertWhole(body.stock, 'Stock', { min: 0, max: MAX_RUPEES });
    if ('lowStockAlert' in body && body.lowStockAlert !== null && body.lowStockAlert !== '') assertWhole(body.lowStockAlert, 'Low stock alert', { min: 0, max: 100000 });
    if ('clubPrice' in body && body.clubPrice !== null && body.clubPrice !== '') assertRupees(body.clubPrice, 'Club price', { max: MAX_RUPEES });
    if ('images' in body) {
        if (!Array.isArray(body.images) || body.images.length > 20) throw new HttpError('A product can have 1 to 20 photos', 400);
        body.images.forEach((url) => assertImageUrl(url, 'Product photo', { required: true }));
    }
    if ('variants' in body && Array.isArray(body.variants)) {
        if (body.variants.length > 20) throw new HttpError('A product can have up to 20 options', 400);
        for (const v of body.variants) {
            if (!v || typeof v !== 'object') throw new HttpError('Each option needs a name and a price', 400);
            assertText(v.label, 'Option name', 150, { required: true });
            assertRupees(v.price, `Price of "${v.label}"`, { max: MAX_RUPEES });
            if (v.originalPrice !== undefined && v.originalPrice !== null && v.originalPrice !== '') assertRupees(v.originalPrice, `MRP of "${v.label}"`, { max: MAX_RUPEES });
            assertWhole(v.stock ?? 0, `Stock of "${v.label}"`, { min: 0, max: MAX_RUPEES });
            assertText(v.sku ?? '', 'SKU', 100);
            assertText(v.netQuantity ?? '', 'Net quantity', 100);
            assertText(v.tag ?? '', 'Option ribbon', 40);
            assertImageUrl(v.image, 'Option picture');
        }
    }
}

/** Goods may not be sold above the printed MRP. (An MRP of 0 or none means it was not given.) */
function assertNotAboveMrp(price, mrp, what) {
    if (Number(mrp) > 0 && Number(price) > Number(mrp)) throw new HttpError(`${what} cannot be higher than its MRP`, 400);
}

/** Checks the base price and each pack size that is being saved; `saved` supplies the side that is not being changed. */
function assertPricesWithinMrp(body, saved = {}) {
    if ('price' in body || 'originalPrice' in body) assertNotAboveMrp(body.price ?? saved.price, body.originalPrice ?? saved.originalPrice, 'The selling price');
    for (const v of Array.isArray(body.variants) ? body.variants : []) assertNotAboveMrp(v.price, v.originalPrice, `The price of "${v.label}"`);
}

/** A product may be saved as a hidden draft without a price, but never shown to shoppers until it has one. */
function assertPriceBeforePublish(published, price, variants) {
    if (!published) return;
    const hasPrice = Number(price) > 0 || (Array.isArray(variants) && variants.some((v) => Number(v?.price) > 0));
    if (!hasPrice) throw new HttpError('Set a price before showing this product in the shop', 400);
}

// Short cache (30s): this list grows with the catalog and is fetched on nearly every storefront page.
// The admin panel reads/writes through a DIFFERENT URL (/api/products/admin/all), so admins always see fresh data.
router.get('/products', asyncRoute(async (req, res) => {
    sendJson(res, await repo.getPublished(), 200, 30);
}, 'Failed to fetch products'));

router.get('/products/admin/all', asyncRoute(async (req, res) => {
    requireAdmin(req);
    sendJson(res, await repo.getAdmin());
}, 'Failed to fetch products'));

router.get('/products/trending', asyncRoute(async (req, res) => {
    sendJson(res, await repo.getTrending(), 200, 30);
}, 'Failed to fetch trending products'));

router.get('/products/admin/:id', asyncRoute(async (req, res) => {
    requireAdmin(req);
    const product = await repo.getById(req.params.id);
    if (!product) return sendError(res, 'Product not found', 404);
    sendJson(res, product);
}, 'Failed to fetch product'));

router.post('/products', asyncRoute(async (req, res) => {
    requireAdmin(req);
    const body = req.body || {};
    validateProduct(body, true);
    assertPricesWithinMrp(body);
    assertPriceBeforePublish(body.isPublished ?? true, body.price, body.variants);

    const now = new Date().toISOString();
    const product = {
        id: generateId('product'),
        title: body.title,
        price: Number(body.price),
        originalPrice: Number(body.originalPrice),
        // Always worked out from the two prices, so a "% off" label cannot claim a saving that is not there.
        discount: ProductRepository.calcDiscount(Number(body.price), Number(body.originalPrice)),
        category: body.category,
        tags: body.tags ?? [],
        rating: Number(body.rating ?? 0),
        reviewCount: Number.parseInt(body.reviewCount ?? 0, 10),
        description: body.description,
        features: body.features ?? [],
        badges: Array.isArray(body.badges) ? body.badges : [],
        stock: Number.parseInt(body.stock, 10),
        images: body.images,
        variants: Array.isArray(body.variants) ? body.variants : [],
        ingredients: body.ingredients ?? [],
        howToUse: body.howToUse ?? [],
        nutrition: body.nutrition ?? { servingSize: '', rows: [] },
        faqs: body.faqs ?? [],
        concerns: body.concerns ?? [],
        videos: body.videos ?? [],
        infoBanners: body.infoBanners ?? [],
        highlights: body.highlights ?? [],
        clubEligible: body.clubEligible !== false,
        clubPrice: body.clubPrice ?? null,
        series: body.series ?? '',
        lowStockAlert: body.lowStockAlert ?? null,
        isNew: Boolean(body.isNew ?? false),
        isBestSeller: Boolean(body.isBestSeller ?? false),
        isTrendingPinned: Boolean(body.isTrendingPinned ?? false),
        orbitFeatured: Boolean(body.orbitFeatured ?? false),
        orbitSortOrder: Number.parseInt(body.orbitSortOrder ?? 0, 10),
        showTrustBadges: 'showTrustBadges' in body ? Boolean(body.showTrustBadges) : true,
        isPublished: Boolean(body.isPublished ?? true),
        codEnabled: 'codEnabled' in body ? Boolean(body.codEnabled) : true,
        onlinePaymentEnabled: 'onlinePaymentEnabled' in body ? Boolean(body.onlinePaymentEnabled) : true,
        createdAt: now,
        updatedAt: now,
    };

    sendJson(res, await repo.create(product), 201);
}, 'Failed to create product'));

router.get('/products/:id', asyncRoute(async (req, res) => {
    const product = await repo.getPublicById(req.params.id);
    if (!product) return sendError(res, 'Product not found', 404);
    sendJson(res, product, 200, 30);
}, 'Failed to fetch product'));

router.put('/products/:id', asyncRoute(async (req, res) => {
    requireAdmin(req);
    const body = req.body || {};
    const product = await repo.getById(req.params.id);
    if (!product) return sendError(res, 'Product not found', 404);

    const allowed = ['title', 'price', 'originalPrice', 'discount', 'category', 'tags', 'rating', 'reviewCount',
        'description', 'features', 'badges', 'stock', 'images', 'isNew', 'isBestSeller', 'isTrendingPinned',
        'orbitFeatured', 'orbitSortOrder', 'showTrustBadges', 'isPublished', 'codEnabled', 'onlinePaymentEnabled', 'variants',
        'ingredients', 'howToUse', 'nutrition', 'faqs', 'concerns', 'videos', 'infoBanners', 'highlights', 'clubEligible', 'clubPrice', 'series', 'lowStockAlert'];

    const changes = Object.fromEntries(Object.entries(body).filter(([k]) => allowed.includes(k)));
    if ('variants' in changes && !Array.isArray(changes.variants)) delete changes.variants;
    validateProduct(changes, false);
    assertPricesWithinMrp(changes, product);

    const price = Number(changes.price ?? product.price);
    const originalPrice = Number(changes.originalPrice ?? product.originalPrice);
    assertPriceBeforePublish(changes.isPublished ?? product.isPublished, price, changes.variants ?? product.variants);
    changes.discount = ProductRepository.calcDiscount(price, originalPrice);
    changes.updatedAt = new Date().toISOString();

    const updated = await repo.update(req.params.id, changes);
    if (!updated) return sendError(res, 'Product not found', 404);
    sendJson(res, updated);
}, 'Failed to update product'));

// Quick stock update from the product list: only the counts change, nothing else on the product.
router.put('/products/:id/stock', asyncRoute(async (req, res) => {
    requireAdmin(req);
    const body = req.body || {};
    const product = await repo.getById(req.params.id);
    if (!product) return sendError(res, 'Product not found', 404);
    const count = (value, label) => assertWhole(value, label, { min: 0, max: 1000000 });
    // The alert level is saved with the stock: the shop is warned about this product when its stock is at or below it.
    const alert = body.lowStockAlert === undefined || body.lowStockAlert === null || body.lowStockAlert === '' ? undefined : assertWhole(body.lowStockAlert, 'Low stock alert', { min: 0, max: 100000 });

    if (product.variants?.length > 0) {
        const list = Array.isArray(body.variants) ? body.variants : [];
        if (list.length === 0) return sendError(res, 'Enter the stock for each pack size', 400);
        const known = new Map(product.variants.map((v) => [v.id, v.label]));
        const variants = list.map((v) => {
            const id = String(v?.id || '');
            if (!known.has(id)) throw new HttpError('That pack size is no longer on this product. Close and open it again.', 400);
            return { id, stock: count(v.stock, `Stock for ${known.get(id)}`) };
        });
        return sendJson(res, await repo.setStock(product.id, { variants, lowStockAlert: alert }));
    }
    return sendJson(res, await repo.setStock(product.id, { stock: count(body.stock, 'Stock'), lowStockAlert: alert }));
}, 'Failed to update stock'));

router.delete('/products/:id', asyncRoute(async (req, res) => {
    requireAdmin(req);
    const deleted = await repo.delete(req.params.id);
    if (!deleted) return sendError(res, 'Product not found', 404);
    sendJson(res, { success: true });
}, 'Failed to delete product'));

export default router;
