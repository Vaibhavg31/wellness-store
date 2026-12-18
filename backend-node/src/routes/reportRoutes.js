import { Router } from 'express';
import { requireAdmin } from '../lib/auth.js';
import { asyncRoute, sendJson, sendError, sendCsv } from '../lib/response.js';
import { getPool } from '../lib/db.js';
import { reportRange } from '../lib/reportPeriods.js';
import { salesReport, ordersReport, purchasesReport, stockReport, REPORT_TYPES } from '../lib/reportBuilders.js';
import { exportReportPdf } from '../lib/exportHelper.js';
import { OrderRepository } from '../repositories/orderRepository.js';
import { ProductRepository } from '../repositories/productRepository.js';
import { allCosts } from './purchaseRoutes.js';

const router = Router();
const orders = new OrderRepository();
const products = new ProductRepository();

const SOURCE_TEXT = { website: 'Website orders only', direct: 'Direct orders only' };
const PAYMENT_TEXT = { cod: 'Cash on delivery only', razorpay: 'Paid online only' };

/** The purchases in a date range, in the shape the report builder reads. */
async function purchasesIn({ from, to }) {
    const [rows] = await getPool().query('SELECT * FROM purchases WHERE purchased_on >= ? AND purchased_on <= ? ORDER BY purchased_on, created_at', [from, to]);
    return rows.map((r) => ({
        productId: r.product_id, productTitle: r.product_title, variantLabel: r.variant_label || '', supplier: r.supplier, reference: r.reference,
        purchasedOn: typeof r.purchased_on === 'string' ? r.purchased_on.slice(0, 10) : new Date(r.purchased_on.getTime() - r.purchased_on.getTimezoneOffset() * 60000).toISOString().slice(0, 10),
        mode: r.entry_mode, boxes: Number(r.boxes), unitsPerBox: Number(r.units_per_box), boxPrice: Number(r.box_price), quantity: Number(r.quantity),
        extraCost: Number(r.extra_cost), totalCost: Number(r.total_cost), unitCost: Number(r.unit_cost), avgCostAfter: Number(r.avg_cost_after),
    }));
}

/**
 * GET /reports/admin/:type?from=&to=&group=day|week|month&source=&payment=&format=json|csv|pdf
 * type: sales | orders | purchases | stock. The page and the downloads use this one route, so a file always matches what was on screen.
 */
router.get('/reports/admin/:type', asyncRoute(async (req, res) => {
    requireAdmin(req);
    const type = String(req.params.type);
    if (!REPORT_TYPES.includes(type)) return sendError(res, 'Choose a report: sales, orders, purchases or stock', 400);
    const format = String(req.query.format || 'json').toLowerCase();
    if (!['json', 'csv', 'pdf'].includes(format)) return sendError(res, 'Invalid format. Use json, csv or pdf.', 400);

    const range = reportRange(req.query);
    const source = ['website', 'direct'].includes(req.query.source) ? req.query.source : '';
    const payment = ['cod', 'razorpay'].includes(req.query.payment) ? req.query.payment : '';

    let report;
    if (type === 'stock') {
        report = stockReport({ products: await products.getAdmin(), costs: await allCosts() });
    } else if (type === 'purchases') {
        report = purchasesReport({ purchases: await purchasesIn(range), range });
    } else {
        const list = await orders.listAdminFiltered({ from: range.from, to: range.to, source, payment, sort: 'createdAt', order: 'asc' });
        const note = [SOURCE_TEXT[source], PAYMENT_TEXT[payment]].filter(Boolean).join(', ');
        report = type === 'sales'
            ? salesReport({ orders: list, costs: await allCosts(), range })
            : ordersReport({ orders: list, range, filtersNote: note });
        if (type === 'sales' && note) report.subtitle += ` ${note}.`;
    }
    report.range = type === 'stock' ? null : range;
    report.type = type;

    const name = type === 'stock'
        ? 'chikit-stock-report'
        : `chikit-${type}-report${source ? `-${source}-orders` : ''}${payment ? (payment === 'cod' ? '-cash-on-delivery' : '-paid-online') : ''}-${range.from}-to-${range.to}-by-${range.group}`;

    if (format === 'pdf') return exportReportPdf(res, `${name}.pdf`, report);
    if (format === 'csv') {
        const rows = [[report.subtitle], [], ['Headline figures'], ...report.cards.map((c) => [c.label, c.value])];
        for (const s of report.sections) {
            rows.push([], [s.title], ...(s.note ? [[s.note]] : []), s.columns.map((c) => c.label), ...s.rows);
            if (s.totals) rows.push(s.totals);
        }
        return sendCsv(res, `${name}.csv`, [report.title], rows);
    }
    sendJson(res, report);
}, 'Failed to build the report'));

export default router;
