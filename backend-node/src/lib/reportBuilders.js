import { countsTowardRevenue } from './orderRevenue.js';
import { indiaDay, periodOf, periodsBetween } from './reportPeriods.js';

/**
 * The shop's reports, worked out from plain lists (orders, purchases, products, costs), so they can be tested without a database.
 * Every report is { title, subtitle, cards: [{ label, value, kind, hint }], sections: [{ key, title, note, columns: [{ label, kind }], rows, totals }] }.
 * A column's `kind` is 'text', 'int', 'money' or 'percent' (the page formats numbers; the CSV and PDF keep them plain).
 * Money is in rupees; the cost of a bottle is the moving average kept by the purchases (lib/purchaseMath.js).
 */
const r2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
const costKey = (productId, variantId) => `${productId}|${variantId || ''}`;
const pct = (part, whole) => (whole > 0 ? Math.round((part / whole) * 1000) / 10 : 0);

const STATUS_NAME = { placed: 'New', confirmed: 'Confirmed', packed: 'Packed', shipped: 'Shipped', out_for_delivery: 'Out for delivery', delivered: 'Delivered', cancelled: 'Cancelled', returned: 'Returned', payment_failed: 'Payment failed' };
const PAYMENT_NAME = { cod: 'Cash on delivery', razorpay: 'Paid online', offline: 'Paid offline (direct order)', pending: 'Payment pending (direct order)' };
const SOURCE_NAME = { website: 'Website orders', direct: 'Direct orders' };
const CANCELLED_BY_NAME = { customer: 'Customer', admin: 'Shop (admin)', system: 'System (payment time ran out)' };

const PERIOD_HEAD = { day: 'Day', week: 'Week', month: 'Month' };

function table(key, title, columns, rows, { totals, note } = {}) {
    return { key, title, note: note || '', columns, rows, totals: totals || null };
}

/** Get-or-create in a Map, so the tallies below stay short. */
function slot(map, key, make) {
    if (!map.has(key)) map.set(key, make());
    return map.get(key);
}

/** What one line of an order sold for after its share of the coupon, and what it cost (when the cost of that bottle is known). */
function lineFigures(order, item, costs) {
    const gross = r2(Number(item.price) * Number(item.quantity));
    const itemsValue = (order.items || []).reduce((s, i) => s + Number(i.price) * Number(i.quantity), 0);
    const share = itemsValue > 0 ? Number(order.discountAmount || 0) / itemsValue : 0;
    const net = r2(gross * (1 - share));
    const avg = costs[costKey(item.productId, item.variantId)]?.avgCost || 0;
    return { gross, net, cost: avg > 0 ? r2(avg * item.quantity) : null, avg };
}

export function salesReport({ orders, costs = {}, range }) {
    const live = orders.filter(countsTowardRevenue);
    const blank = (label) => ({ label, orders: 0, units: 0, items: 0, discount: 0, delivery: 0, cod: 0, revenue: 0, profit: 0 });
    const periods = new Map(periodsBetween(range.from, range.to, range.group).map((p) => [p.key, blank(p.label)]));
    const products = new Map();
    const payment = new Map();
    const source = new Map();
    const sum = { orders: 0, units: 0, items: 0, discount: 0, delivery: 0, cod: 0, revenue: 0, profit: 0, knownUnits: 0 };

    for (const order of live) {
        const period = periodOf(indiaDay(order.createdAt), range.group);
        const p = slot(periods, period.key, () => blank(period.label));
        const total = Number(order.total || 0);
        const discount = Number(order.discountAmount || 0);
        const delivery = Number(order.deliveryFee || 0);
        const cod = Number(order.codFee || 0);
        p.orders += 1; sum.orders += 1;
        p.discount += discount; sum.discount += discount;
        p.delivery += delivery; sum.delivery += delivery;
        p.cod += cod; sum.cod += cod;
        p.revenue += total; sum.revenue += total;
        for (const item of order.items || []) {
            const { gross, net, cost, avg } = lineFigures(order, item, costs);
            const qty = Number(item.quantity) || 0;
            p.units += qty; sum.units += qty; p.items += gross; sum.items += gross;
            const row = slot(products, `${item.productId}|${item.variantId || ''}`, () => ({ title: item.title || 'Item', units: 0, gross: 0, net: 0, cost: 0, knownNet: 0, knownUnits: 0, avg }));
            row.units += qty; row.gross += gross; row.net += net;
            if (cost !== null) {
                row.cost += cost; row.knownNet += net; row.knownUnits += qty;
                p.profit += net - cost; sum.profit += net - cost; sum.knownUnits += qty;
            }
        }
        const pay = slot(payment, order.payment, () => ({ orders: 0, revenue: 0 }));
        pay.orders += 1; pay.revenue += total;
        const src = slot(source, order.orderSource || 'website', () => ({ orders: 0, revenue: 0 }));
        src.orders += 1; src.revenue += total;
    }

    const periodRows = [...periods.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([, p]) => [p.label, p.orders, p.units, r2(p.items), r2(p.discount), r2(p.delivery), r2(p.cod), r2(p.revenue), r2(p.profit)]);
    const productRows = [...products.values()].sort((a, b) => b.net - a.net).map((p) => [
        p.title, p.units, r2(p.gross), r2(p.net),
        p.knownUnits > 0 ? r2(p.cost / p.knownUnits) : null,
        p.knownUnits > 0 ? r2(p.knownNet - p.cost) : null,
        p.knownUnits > 0 ? pct(p.knownNet - p.cost, p.knownNet) : null,
    ]);
    return {
        title: 'Sales report',
        subtitle: `${range.from} to ${range.to}. Orders that count as sales: not cancelled or returned, and paid when paid online.`,
        cards: [
            { label: 'Revenue', value: r2(sum.revenue), kind: 'money', hint: 'What customers paid, delivery and cash on delivery charges included' },
            { label: 'Orders', value: sum.orders, kind: 'int' },
            { label: 'Bottles sold', value: sum.units, kind: 'int' },
            { label: 'Average order', value: sum.orders ? r2(sum.revenue / sum.orders) : 0, kind: 'money' },
            { label: 'Discounts given', value: r2(sum.discount), kind: 'money' },
            { label: 'Estimated profit', value: r2(sum.profit), kind: 'money', hint: `On products whose cost is known (${pct(sum.knownUnits, sum.units)}% of bottles sold). Add purchases to improve this.` },
        ],
        sections: [
            table('periods', `Sales by ${range.group}`, [
                { label: PERIOD_HEAD[range.group], kind: 'text' }, { label: 'Orders', kind: 'int' }, { label: 'Bottles', kind: 'int' },
                { label: 'Items value', kind: 'money' }, { label: 'Discounts', kind: 'money' }, { label: 'Delivery charged', kind: 'money' }, { label: 'COD charge', kind: 'money' }, { label: 'Revenue', kind: 'money' }, { label: 'Est. profit', kind: 'money' },
            ], periodRows, { totals: ['Total', sum.orders, sum.units, r2(sum.items), r2(sum.discount), r2(sum.delivery), r2(sum.cod), r2(sum.revenue), r2(sum.profit)] }),
            table('products', 'Sales by product', [
                { label: 'Product', kind: 'text' }, { label: 'Bottles', kind: 'int' }, { label: 'Sales value', kind: 'money' }, { label: 'After coupons', kind: 'money' },
                { label: 'Cost of one', kind: 'money' }, { label: 'Est. profit', kind: 'money' }, { label: 'Margin %', kind: 'percent' },
            ], productRows, { note: 'Cost of one is the average cost kept by Purchases. A blank means no purchase has been entered for that product yet.' }),
            table('payment', 'Cash on delivery and online', [{ label: 'Payment', kind: 'text' }, { label: 'Orders', kind: 'int' }, { label: 'Revenue', kind: 'money' }],
                [...payment.entries()].map(([k, v]) => [PAYMENT_NAME[k] || k, v.orders, r2(v.revenue)])),
            table('source', 'Website and direct orders', [{ label: 'Where', kind: 'text' }, { label: 'Orders', kind: 'int' }, { label: 'Revenue', kind: 'money' }],
                [...source.entries()].map(([k, v]) => [SOURCE_NAME[k] || k, v.orders, r2(v.revenue)])),
        ],
    };
}

export function ordersReport({ orders, range, filtersNote = '' }) {
    const byStatus = new Map();
    const byPayment = new Map();
    const bySource = new Map();
    const cancelled = new Map();
    const blank = (label) => ({ label, orders: 0, cancelled: 0, revenue: 0 });
    const periods = new Map(periodsBetween(range.from, range.to, range.group).map((p) => [p.key, blank(p.label)]));
    const c = { total: 0, newOrders: 0, active: 0, delivered: 0, cancelled: 0, returns: 0, byCustomer: 0, byAdmin: 0, bySystem: 0, revenue: 0 };

    for (const o of orders) {
        c.total += 1;
        const status = o.status || 'placed';
        const total = Number(o.total || 0);
        const bucket = slot(byStatus, status, () => ({ orders: 0, value: 0 }));
        bucket.orders += 1; bucket.value += total;
        if (status === 'placed') c.newOrders += 1;
        else if (status === 'delivered') c.delivered += 1;
        else if (status === 'cancelled') c.cancelled += 1;
        else if (status !== 'returned') c.active += 1;
        if (o.returnStatus) c.returns += 1;
        if (status === 'cancelled') {
            const who = o.cancelledBy || 'admin';
            if (who === 'customer') c.byCustomer += 1; else if (who === 'system') c.bySystem += 1; else c.byAdmin += 1;
            const key = `${who}|${o.cancelReason || 'No reason recorded'}`;
            cancelled.set(key, (cancelled.get(key) || 0) + 1);
        }
        const period = periodOf(indiaDay(o.createdAt), range.group);
        const p = slot(periods, period.key, () => blank(period.label));
        p.orders += 1;
        if (status === 'cancelled') p.cancelled += 1;
        if (countsTowardRevenue(o)) { p.revenue += total; c.revenue += total; }
        const pay = slot(byPayment, o.payment, () => ({ orders: 0, value: 0 }));
        pay.orders += 1; pay.value += total;
        const src = slot(bySource, o.orderSource || 'website', () => ({ orders: 0, value: 0 }));
        src.orders += 1; src.value += total;
    }
    const detail = orders.map((o) => [
        o.id, indiaDay(o.createdAt), o.shipping?.name || '', o.shipping?.city || '', (o.items || []).map((i) => `${i.title || 'Item'} x${i.quantity}`).join('; '),
        r2(o.total), PAYMENT_NAME[o.payment] || o.payment || '', SOURCE_NAME[o.orderSource || 'website'] || '', STATUS_NAME[o.status] || o.status || '',
        o.status === 'cancelled' ? (CANCELLED_BY_NAME[o.cancelledBy || 'admin'] || '') : '', o.status === 'cancelled' ? (o.cancelReason || '') : '',
    ]);
    return {
        title: 'Order report',
        subtitle: `${range.from} to ${range.to}${filtersNote ? `. ${filtersNote}` : ''}. Every order placed in these dates, whatever became of it.`,
        cards: [
            { label: 'Orders placed', value: c.total, kind: 'int' },
            { label: 'Delivered', value: c.delivered, kind: 'int' },
            { label: 'In progress', value: c.newOrders + c.active, kind: 'int', hint: `${c.newOrders} new, ${c.active} being packed or on the way` },
            { label: 'Cancelled', value: c.cancelled, kind: 'int', hint: `${c.byCustomer} by customers, ${c.byAdmin} by the shop, ${c.bySystem} by the system` },
            { label: 'Returns asked', value: c.returns, kind: 'int' },
            { label: 'Revenue', value: r2(c.revenue), kind: 'money', hint: 'From orders that count as sales' },
        ],
        sections: [
            table('periods', `Orders by ${range.group}`, [{ label: PERIOD_HEAD[range.group], kind: 'text' }, { label: 'Orders', kind: 'int' }, { label: 'Cancelled', kind: 'int' }, { label: 'Revenue', kind: 'money' }],
                [...periods.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([, p]) => [p.label, p.orders, p.cancelled, r2(p.revenue)]), { totals: ['Total', c.total, c.cancelled, r2(c.revenue)] }),
            table('status', 'Orders by status', [{ label: 'Status', kind: 'text' }, { label: 'Orders', kind: 'int' }, { label: 'Value', kind: 'money' }],
                [...byStatus.entries()].map(([k, v]) => [STATUS_NAME[k] || k, v.orders, r2(v.value)])),
            table('cancelled', 'Cancellations: who and why', [{ label: 'Cancelled by', kind: 'text' }, { label: 'Reason', kind: 'text' }, { label: 'Orders', kind: 'int' }],
                [...cancelled.entries()].map(([k, n]) => { const [who, why] = k.split('|'); return [CANCELLED_BY_NAME[who] || who, why, n]; }).sort((a, b) => a[0].localeCompare(b[0]) || b[2] - a[2])),
            table('payment', 'Cash on delivery and online', [{ label: 'Payment', kind: 'text' }, { label: 'Orders', kind: 'int' }, { label: 'Value', kind: 'money' }],
                [...byPayment.entries()].map(([k, v]) => [PAYMENT_NAME[k] || k, v.orders, r2(v.value)])),
            table('source', 'Website and direct orders', [{ label: 'Where', kind: 'text' }, { label: 'Orders', kind: 'int' }, { label: 'Value', kind: 'money' }],
                [...bySource.entries()].map(([k, v]) => [SOURCE_NAME[k] || k, v.orders, r2(v.value)])),
            table('detail', 'Every order', [
                { label: 'Order', kind: 'text' }, { label: 'Date', kind: 'text' }, { label: 'Customer', kind: 'text' }, { label: 'City', kind: 'text' }, { label: 'Items', kind: 'text' }, { label: 'Total', kind: 'money' },
                { label: 'Payment', kind: 'text' }, { label: 'Type', kind: 'text' }, { label: 'Status', kind: 'text' }, { label: 'Cancelled by', kind: 'text' }, { label: 'Cancel reason', kind: 'text' },
            ], detail),
        ],
    };
}

export function purchasesReport({ purchases, range }) {
    const blank = (label) => ({ label, entries: 0, units: 0, spent: 0 });
    const periods = new Map(periodsBetween(range.from, range.to, range.group).map((p) => [p.key, blank(p.label)]));
    const byProduct = new Map();
    const bySupplier = new Map();
    let units = 0;
    let spent = 0;
    for (const p of purchases) {
        units += p.quantity; spent += p.totalCost;
        const period = periodOf(p.purchasedOn, range.group);
        const row = slot(periods, period.key, () => blank(period.label));
        row.entries += 1; row.units += p.quantity; row.spent += p.totalCost;
        const name = p.variantLabel ? `${p.productTitle} · ${p.variantLabel}` : p.productTitle;
        const prod = slot(byProduct, name, () => ({ units: 0, spent: 0, last: 0, lastDate: '' }));
        prod.units += p.quantity; prod.spent += p.totalCost;
        if (p.purchasedOn >= prod.lastDate) { prod.last = p.unitCost; prod.lastDate = p.purchasedOn; }
        const s = slot(bySupplier, p.supplier || 'Not entered', () => ({ entries: 0, units: 0, spent: 0 }));
        s.entries += 1; s.units += p.quantity; s.spent += p.totalCost;
    }
    return {
        title: 'Purchase report',
        subtitle: `${range.from} to ${range.to}. Stock bought from suppliers.`,
        cards: [
            { label: 'Spent on stock', value: r2(spent), kind: 'money' },
            { label: 'Purchases entered', value: purchases.length, kind: 'int' },
            { label: 'Bottles bought', value: units, kind: 'int' },
            { label: 'Average cost of a bottle', value: units ? r2(spent / units) : 0, kind: 'money' },
        ],
        sections: [
            table('periods', `Purchases by ${range.group}`, [{ label: PERIOD_HEAD[range.group], kind: 'text' }, { label: 'Purchases', kind: 'int' }, { label: 'Bottles', kind: 'int' }, { label: 'Spent', kind: 'money' }],
                [...periods.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([, p]) => [p.label, p.entries, p.units, r2(p.spent)]), { totals: ['Total', purchases.length, units, r2(spent)] }),
            table('products', 'By product', [{ label: 'Product', kind: 'text' }, { label: 'Bottles', kind: 'int' }, { label: 'Spent', kind: 'money' }, { label: 'Average cost of one', kind: 'money' }, { label: 'Latest cost of one', kind: 'money' }],
                [...byProduct.entries()].sort((a, b) => b[1].spent - a[1].spent).map(([name, v]) => [name, v.units, r2(v.spent), v.units ? r2(v.spent / v.units) : 0, r2(v.last)])),
            table('suppliers', 'By supplier', [{ label: 'Supplier', kind: 'text' }, { label: 'Purchases', kind: 'int' }, { label: 'Bottles', kind: 'int' }, { label: 'Spent', kind: 'money' }],
                [...bySupplier.entries()].sort((a, b) => b[1].spent - a[1].spent).map(([name, v]) => [name, v.entries, v.units, r2(v.spent)])),
            table('detail', 'Every purchase', [
                { label: 'Date', kind: 'text' }, { label: 'Product', kind: 'text' }, { label: 'Supplier', kind: 'text' }, { label: 'Bill no.', kind: 'text' }, { label: 'Boxes', kind: 'int' }, { label: 'Bottles in a box', kind: 'int' },
                { label: 'Box price', kind: 'money' }, { label: 'Bottles', kind: 'int' }, { label: 'Extra cost', kind: 'money' }, { label: 'Total cost', kind: 'money' }, { label: 'Cost of one', kind: 'money' }, { label: 'Average cost after', kind: 'money' },
            ], purchases.map((p) => [p.purchasedOn, p.variantLabel ? `${p.productTitle} · ${p.variantLabel}` : p.productTitle, p.supplier, p.reference, p.mode === 'box' ? p.boxes : null, p.mode === 'box' ? p.unitsPerBox : null, p.mode === 'box' ? r2(p.boxPrice) : null, p.quantity, r2(p.extraCost), r2(p.totalCost), p.unitCost, p.avgCostAfter])),
        ],
    };
}

/** Stock on the shelf now: each product (or pack size) with its alert level, cost, price, margin and the money tied up in it. */
export function stockReport({ products, costs = {} }) {
    const lines = [];
    for (const p of products) {
        const alert = p.lowStockAlert === null || p.lowStockAlert === undefined || !Number.isFinite(Number(p.lowStockAlert)) ? 5 : Number(p.lowStockAlert);
        const sizes = p.variants?.length
            ? p.variants.map((v) => ({ variantId: v.id, label: v.label, stock: Number(v.stock) || 0, price: Number(v.price) || 0 }))
            : [{ variantId: '', label: '', stock: Number(p.stock) || 0, price: Number(p.price) || 0 }];
        for (const s of sizes) {
            const cost = costs[costKey(p.id, s.variantId)] || { avgCost: 0, lastCost: 0 };
            const status = s.stock <= 0 ? 'Sold out' : s.stock <= alert ? 'Low' : 'Fine';
            lines.push({ name: s.label ? `${p.title} · ${s.label}` : p.title, live: p.isPublished !== false, stock: s.stock, alert, status, avg: cost.avgCost, last: cost.lastCost, price: s.price, value: r2(s.stock * cost.avgCost) });
        }
    }
    const units = lines.reduce((s, l) => s + l.stock, 0);
    const value = lines.reduce((s, l) => s + l.value, 0);
    const low = lines.filter((l) => l.live && l.status === 'Low').length;
    const out = lines.filter((l) => l.live && l.status === 'Sold out').length;
    return {
        title: 'Stock report',
        subtitle: 'What is on the shelf right now, with each product\'s own alert level.',
        cards: [
            { label: 'Bottles on the shelf', value: units, kind: 'int' },
            { label: 'Stock value at cost', value: r2(value), kind: 'money', hint: 'Bottles on the shelf times their average cost' },
            { label: 'Running low', value: low, kind: 'int', hint: 'At or below the product\'s own alert level' },
            { label: 'Sold out', value: out, kind: 'int' },
        ],
        sections: [
            table('stock', 'Every product', [
                { label: 'Product', kind: 'text' }, { label: 'On the shelf', kind: 'int' }, { label: 'Alert at', kind: 'int' }, { label: 'Status', kind: 'text' }, { label: 'Average cost of one', kind: 'money' },
                { label: 'Latest cost of one', kind: 'money' }, { label: 'Selling price', kind: 'money' }, { label: 'Margin %', kind: 'percent' }, { label: 'Stock value', kind: 'money' },
            ], lines.sort((a, b) => (a.status === 'Fine') - (b.status === 'Fine') || a.stock - b.stock).map((l) => [
                l.name, l.stock, l.alert, l.status, l.avg > 0 ? r2(l.avg) : null, l.last > 0 ? r2(l.last) : null, l.price, l.avg > 0 && l.price > 0 ? pct(l.price - l.avg, l.price) : null, l.value,
            ])),
        ],
    };
}

export const REPORT_TYPES = ['sales', 'orders', 'purchases', 'stock'];
