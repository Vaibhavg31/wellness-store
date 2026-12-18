import { Router } from 'express';
import { requireAdmin } from '../lib/auth.js';
import { asyncRoute, sendJson, sendError, HttpError } from '../lib/response.js';
import { getPool, generateId } from '../lib/db.js';
import { assertText } from '../lib/validate.js';
import { purchaseFigures, marginOf } from '../lib/purchaseMath.js';
import { ProductRepository } from '../repositories/productRepository.js';
import { todayInIndia } from '../lib/reportPeriods.js';

const router = Router();
const products = new ProductRepository();
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const nowDb = () => new Date().toISOString().slice(0, 23).replace('T', ' ');

const rowOut = (r) => ({
    id: r.id, productId: r.product_id, variantId: r.variant_id || '', productTitle: r.product_title, variantLabel: r.variant_label || '',
    supplier: r.supplier, reference: r.reference, purchasedOn: typeof r.purchased_on === 'string' ? r.purchased_on.slice(0, 10) : new Date(r.purchased_on.getTime() - r.purchased_on.getTimezoneOffset() * 60000).toISOString().slice(0, 10),
    mode: r.entry_mode, boxes: Number(r.boxes), unitsPerBox: Number(r.units_per_box), boxPrice: Number(r.box_price), quantity: Number(r.quantity),
    goodsCost: Number(r.goods_cost), extraCost: Number(r.extra_cost), totalCost: Number(r.total_cost), unitCost: Number(r.unit_cost),
    stockBefore: Number(r.stock_before), avgCostBefore: Number(r.avg_cost_before), avgCostAfter: Number(r.avg_cost_after),
    addedToStock: Boolean(r.added_to_stock), note: r.note, createdAt: r.created_at instanceof Date ? r.created_at.toISOString() : r.created_at,
});

/** The stock line a purchase is for: the product itself, or one of its pack sizes. Throws when the product or pack no longer exists. */
async function resolveLine(productId, variantId) {
    const product = await products.getById(String(productId || ''));
    if (!product) throw new HttpError('That product no longer exists', 404);
    const sizes = product.variants ?? [];
    if (sizes.length === 0) return { product, variant: null, stock: Number(product.stock) || 0, price: Number(product.price) || 0 };
    const variant = sizes.find((v) => v.id === String(variantId || ''));
    if (!variant) throw new HttpError('Choose the pack size this purchase is for', 400);
    return { product, variant, stock: Number(variant.stock) || 0, price: Number(variant.price) || 0 };
}

async function costOf(productId, variantId) {
    const [rows] = await getPool().query('SELECT avg_cost, last_cost FROM stock_costs WHERE product_id = ? AND variant_id = ?', [productId, variantId || '']);
    return rows[0] ? { avgCost: Number(rows[0].avg_cost), lastCost: Number(rows[0].last_cost) } : { avgCost: 0, lastCost: 0 };
}

/** The cost of one bottle of every product line that has one, keyed "productId|variantId" (for the purchase form and the reports). */
export async function allCosts() {
    const [rows] = await getPool().query('SELECT product_id, variant_id, avg_cost, last_cost FROM stock_costs');
    return Object.fromEntries(rows.map((r) => [`${r.product_id}|${r.variant_id}`, { avgCost: Number(r.avg_cost), lastCost: Number(r.last_cost) }]));
}

router.get('/purchases/admin/costs', asyncRoute(async (req, res) => {
    requireAdmin(req);
    sendJson(res, { costs: await allCosts() });
}, 'Failed to load costs'));

router.get('/purchases/admin', asyncRoute(async (req, res) => {
    requireAdmin(req);
    const { from, to, productId, q } = req.query;
    let sql = 'SELECT * FROM purchases WHERE 1=1';
    const params = [];
    if (DAY.test(String(from || ''))) { sql += ' AND purchased_on >= ?'; params.push(from); }
    if (DAY.test(String(to || ''))) { sql += ' AND purchased_on <= ?'; params.push(to); }
    if (productId) { sql += ' AND product_id = ?'; params.push(String(productId)); }
    if (q) {
        const like = `%${String(q).toLowerCase().trim()}%`;
        sql += ' AND (LOWER(product_title) LIKE ? OR LOWER(supplier) LIKE ? OR LOWER(reference) LIKE ?)';
        params.push(like, like, like);
    }
    sql += ' ORDER BY purchased_on DESC, created_at DESC LIMIT 1000';
    const [rows] = await getPool().query(sql, params);
    sendJson(res, rows.map(rowOut));
}, 'Failed to load purchases'));

/** Works out a purchase without saving it: the form shows what one bottle really costs, the new average and the margin while it is typed. */
router.post('/purchases/admin/preview', asyncRoute(async (req, res) => {
    requireAdmin(req);
    const body = req.body || {};
    const line = await resolveLine(body.productId, body.variantId);
    const cost = await costOf(line.product.id, line.variant?.id);
    let figures;
    try {
        figures = purchaseFigures({ ...body, stockBefore: line.stock, avgBefore: cost.avgCost });
    } catch (err) {
        return sendError(res, err.message, 400);
    }
    sendJson(res, { ...figures, sellingPrice: line.price, lastCost: cost.lastCost, margin: marginOf(line.price, figures.unitCost), marginOnAverage: marginOf(line.price, figures.avgAfter) });
}, 'Failed to work out the purchase'));

router.post('/purchases/admin', asyncRoute(async (req, res) => {
    const admin = requireAdmin(req);
    const body = req.body || {};
    const line = await resolveLine(body.productId, body.variantId);
    const variantId = line.variant?.id || '';
    const cost = await costOf(line.product.id, variantId);
    const addToStock = body.addToStock !== false;

    let f;
    try {
        f = purchaseFigures({ ...body, stockBefore: line.stock, avgBefore: cost.avgCost, addToStock });
    } catch (err) {
        return sendError(res, err.message, 400);
    }
    const purchasedOn = String(body.purchasedOn || todayInIndia());
    if (!DAY.test(purchasedOn) || Number.isNaN(new Date(`${purchasedOn}T00:00:00Z`).getTime())) return sendError(res, 'Enter the date of the purchase', 400);
    if (purchasedOn > todayInIndia(1)) return sendError(res, 'The date of a purchase cannot be in the future', 400);
    const supplier = String(body.supplier ?? '').trim();
    const reference = String(body.reference ?? '').trim();
    const note = String(body.note ?? '').trim();
    assertText(supplier, 'Supplier', 150); assertText(reference, 'Bill number', 100); assertText(note, 'Note', 500);

    const id = generateId('purchase');
    const now = nowDb();
    const pool = getPool();
    await pool.query(
        `INSERT INTO purchases (id, product_id, variant_id, product_title, variant_label, supplier, reference, purchased_on, entry_mode, boxes, units_per_box,
            box_price, quantity, goods_cost, extra_cost, total_cost, unit_cost, stock_before, avg_cost_before, avg_cost_after, added_to_stock, note, created_by, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [id, line.product.id, variantId, line.product.title.slice(0, 300), (line.variant?.label || '').slice(0, 150), supplier, reference, purchasedOn, f.mode, f.boxes, f.unitsPerBox,
            f.boxPrice, f.quantity, f.goodsCost, f.extraCost, f.totalCost, f.unitCost, f.stockBefore, f.avgBefore, f.avgAfter, addToStock ? 1 : 0, note, String(admin.email || admin.acct || 'admin').slice(0, 255), now],
    );
    if (addToStock) {
        if (line.variant) await pool.query('UPDATE product_variants SET stock = stock + ?, updated_at = ? WHERE id = ? AND product_id = ?', [f.quantity, now.slice(0, 19), line.variant.id, line.product.id]);
        else await pool.query('UPDATE products SET stock = stock + ?, updated_at = ? WHERE id = ?', [f.quantity, now.slice(0, 19), line.product.id]);
    }
    await pool.query(
        `INSERT INTO stock_costs (product_id, variant_id, avg_cost, last_cost, updated_at) VALUES (?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE avg_cost = VALUES(avg_cost), last_cost = VALUES(last_cost), updated_at = VALUES(updated_at)`,
        [line.product.id, variantId, f.avgAfter, f.unitCost, now],
    );
    const [rows] = await pool.query('SELECT * FROM purchases WHERE id = ?', [id]);
    sendJson(res, { ...rowOut(rows[0]), margin: marginOf(line.price, f.unitCost), marginOnAverage: marginOf(line.price, f.avgAfter) }, 201);
}, 'Failed to save the purchase'));

/**
 * Undo a purchase. Only the newest purchase of a product (or pack size) can be undone, so the stock and the average cost go back exactly to
 * what they were; an older mistake is corrected by a new purchase. Bottles already sold are not brought back: stock never goes below 0.
 */
router.delete('/purchases/admin/:id', asyncRoute(async (req, res) => {
    requireAdmin(req);
    const pool = getPool();
    const [rows] = await pool.query('SELECT * FROM purchases WHERE id = ?', [req.params.id]);
    const p = rows[0];
    if (!p) return sendError(res, 'Purchase not found', 404);
    const [newer] = await pool.query(
        'SELECT x.id FROM purchases x JOIN purchases me ON me.id = ? WHERE x.product_id = me.product_id AND x.variant_id = me.variant_id AND (x.created_at > me.created_at OR (x.created_at = me.created_at AND x.id > me.id)) LIMIT 1',
        [p.id],
    );
    if (newer.length > 0) return sendError(res, 'Only the newest purchase of a product can be undone. Add a new purchase to correct an older one.', 409);

    const now = nowDb();
    if (p.added_to_stock) {
        if (p.variant_id) await pool.query('UPDATE product_variants SET stock = GREATEST(0, stock - ?), updated_at = ? WHERE id = ? AND product_id = ?', [p.quantity, now.slice(0, 19), p.variant_id, p.product_id]);
        else await pool.query('UPDATE products SET stock = GREATEST(0, stock - ?), updated_at = ? WHERE id = ?', [p.quantity, now.slice(0, 19), p.product_id]);
    }
    await pool.query('DELETE FROM purchases WHERE id = ?', [p.id]);
    const [previous] = await pool.query('SELECT unit_cost FROM purchases WHERE product_id = ? AND variant_id = ? ORDER BY created_at DESC LIMIT 1', [p.product_id, p.variant_id]);
    await pool.query(
        `INSERT INTO stock_costs (product_id, variant_id, avg_cost, last_cost, updated_at) VALUES (?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE avg_cost = VALUES(avg_cost), last_cost = VALUES(last_cost), updated_at = VALUES(updated_at)`,
        [p.product_id, p.variant_id, p.added_to_stock ? p.avg_cost_before : (await costOf(p.product_id, p.variant_id)).avgCost, previous[0] ? previous[0].unit_cost : 0, now],
    );
    sendJson(res, { ok: true });
}, 'Failed to undo the purchase'));

export default router;
