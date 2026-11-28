import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, Package, Star, MessageSquare, ShoppingBag, IndianRupee, AlertTriangle, TrendingUp, Clock, Undo2 } from 'lucide-react';
import { api } from '@/services/api';
import { useAdminAuth, ADMIN_PATH } from '@/contexts/AuthContext';
import { formatPrice } from '@/utils/formatPrice';
import { sumOrderRevenue, orderCountsTowardRevenue } from '@/utils/orderRevenue';
import DashboardCharts from '@/components/admin/charts/DashboardCharts';
import { AdminPageHeader, AdminQuickLink, AdminStatusPill, AdminEmptyState } from '@/components/admin/AdminUi';
import { getStatusLabel, formatOrderDate, shortOrderId, normalizeStatus, displayStatus, isAwaitingPayment } from '@/constants/orders';
import { lowStockLines } from '@/utils/stock';

const STATUS_TONE = {
    placed: 'forest',
    confirmed: 'warning',
    out_for_delivery: 'forest',
    delivered: 'success',
    cancelled: 'danger',
    returned: 'danger',
    awaiting_payment: 'warning',
};

export default function AdminDashboardPage() {
    const { adminToken } = useAdminAuth();
    const [stats, setStats] = useState({
        products: 0,
        categories: 0,
        reviews: 0,
        feedback: 0,
        orders: 0,
        coupons: 0,
        bundles: 0,
        unread: 0,
        revenue: 0,
        newOrders: 0,
        toDispatch: 0,
        pendingReviews: 0,
        openReturns: 0,
    });
    const [products, setProducts] = useState([]);
    const [orders, setOrders] = useState([]);

    useEffect(() => {
        if (!adminToken) return;

        // allSettled, not all: one endpoint failing (e.g. bundles/coupons on
        // a database that hasn't run every migration yet) used to zero out
        // every single stat on the dashboard instead of just its own tile.
        Promise.allSettled([
            api.get('/api/products/admin/all', adminToken),
            api.get('/api/categories/admin/all', adminToken),
            api.get('/api/reviews/admin/all', adminToken),
            api.get('/api/feedback', adminToken),
            api.get('/api/orders/admin/all', adminToken),
            api.get('/api/coupons/admin/all', adminToken),
            api.get('/api/bundles/admin/all', adminToken),
        ]).then((results) => {
            const value = (r, fallback) => (r.status === 'fulfilled' && r.value !== undefined ? r.value : fallback);
            const [productRes, categoryRes, reviewRes, feedbackRes, orderRes, couponRes, bundleRes] = results;

            const productArr  = value(productRes, []);
            const categoryArr = value(categoryRes, []);
            const reviewArr   = value(reviewRes, []);
            const feedbackArr = value(feedbackRes, []);
            const orderList   = value(orderRes, []);
            const couponArr   = value(couponRes, []);
            const bundleArr   = value(bundleRes, []);

            setProducts(Array.isArray(productArr) ? productArr : []);
            setOrders(Array.isArray(orderList) ? orderList : []);
            setStats({
                products: Array.isArray(productArr) ? productArr.length : 0,
                categories: Array.isArray(categoryArr) ? categoryArr.length : 0,
                reviews: Array.isArray(reviewArr) ? reviewArr.length : 0,
                feedback: Array.isArray(feedbackArr) ? feedbackArr.length : 0,
                orders: Array.isArray(orderList) ? orderList.length : 0,
                coupons: Array.isArray(couponArr) ? couponArr.filter((c) => c.isEnabled).length : 0,
                bundles: Array.isArray(bundleArr) ? bundleArr.filter((b) => b.isPublished).length : 0,
                unread: Array.isArray(feedbackArr) ? feedbackArr.filter((f) => !f.isRead).length : 0,
                // An online order still waiting for its payment is not the shop's to confirm yet.
                newOrders: Array.isArray(orderList) ? orderList.filter((o) => normalizeStatus(o.status) === 'placed' && !isAwaitingPayment(o)).length : 0,
                openReturns: Array.isArray(orderList) ? orderList.filter((o) => ['requested', 'approved'].includes(o.returnStatus)).length : 0,
                toDispatch: Array.isArray(orderList) ? orderList.filter((o) => normalizeStatus(o.status) === 'confirmed').length : 0,
                pendingReviews: Array.isArray(reviewArr) ? reviewArr.filter((r) => !r.isApproved).length : 0,
                revenue: sumOrderRevenue(Array.isArray(orderList) ? orderList : []),
            });

            results.forEach((r) => {
                if (r.status === 'rejected') {
                    // eslint-disable-next-line no-console
                    console.warn('[AdminDashboard] a stats request failed:', r.reason);
                }
            });
        });
    }, [adminToken]);

    const recentOrders = useMemo(() => {
        return [...orders]
            .sort((a, b) => new Date(b.createdAt ?? 0) - new Date(a.createdAt ?? 0))
            .slice(0, 5);
    }, [orders]);

    // Live products only, each pack size on its own.
    const lowStock = useMemo(() => lowStockLines(products), [products]);
    const outOfStockCount = useMemo(() => lowStock.filter((line) => line.stock <= 0).length, [lowStock]);

    // Everything that is waiting on the admin, with a deep link that opens the right filtered list.
    const attention = useMemo(() => [
        { key: 'new', count: stats.newOrders, label: 'new orders to confirm', icon: ShoppingBag, to: `${ADMIN_PATH}/orders?status=placed` },
        { key: 'dispatch', count: stats.toDispatch, label: 'confirmed orders to dispatch', icon: Package, to: `${ADMIN_PATH}/orders?status=confirmed` },
        { key: 'returns', count: stats.openReturns, label: 'returns waiting for your answer', icon: Undo2, to: `${ADMIN_PATH}/orders?view=returns` },
        { key: 'reviews', count: stats.pendingReviews, label: 'reviews awaiting approval', icon: Star, to: `${ADMIN_PATH}/reviews?status=pending` },
        { key: 'feedback', count: stats.unread, label: 'unread messages', icon: MessageSquare, to: `${ADMIN_PATH}/feedback` },
        { key: 'stock', count: lowStock.length, label: 'pack sizes low or sold out', icon: AlertTriangle, to: `${ADMIN_PATH}/products?tab=low` },
    ].filter((item) => item.count > 0), [stats, lowStock.length]);

    const bestSellers = useMemo(() => {
        const totals = new Map();
        for (const order of orders) {
            if (!orderCountsTowardRevenue(order)) continue;
            for (const item of order.items ?? []) {
                const key = item.productId || item.title;
                if (!key) continue;
                const existing = totals.get(key) ?? { title: item.title, quantity: 0, revenue: 0 };
                existing.quantity += Number(item.quantity ?? 0);
                existing.revenue += Number(item.quantity ?? 0) * Number(item.price ?? 0);
                totals.set(key, existing);
            }
        }
        return [...totals.values()]
            .sort((a, b) => b.quantity - a.quantity)
            .slice(0, 5);
    }, [orders]);

    // Four numbers that matter day to day. Everything else is one click away in the menu on the left.
    const cards = [
        { label: 'Revenue (all time)', value: formatPrice(stats.revenue), icon: IndianRupee, href: `${ADMIN_PATH}/orders`, highlight: true },
        { label: 'Orders', value: stats.orders, icon: ShoppingBag, href: `${ADMIN_PATH}/orders` },
        { label: 'Products', value: stats.products, icon: Package, href: `${ADMIN_PATH}/products` },
        { label: 'Low stock', value: lowStock.length, sub: outOfStockCount > 0 ? `${outOfStockCount} sold out` : undefined, icon: AlertTriangle, href: `${ADMIN_PATH}/products?tab=low` },
    ];

    return (
        <div>
            <AdminPageHeader
                title="Dashboard"
                subtitle="What needs you today, and how the store is doing"
            />

            <section aria-labelledby="needs-attention" className="rounded-xl border border-admin-border bg-admin-surface p-4 shadow-xs sm:p-5">
                <h2 id="needs-attention" className="mb-3 font-sans text-body font-semibold">Needs your attention</h2>
                {attention.length === 0 ? (
                    <p className="flex items-center gap-2 text-small text-success"><CheckCircle2 size={18} aria-hidden="true" /> You&apos;re all caught up — nothing is waiting on you.</p>
                ) : (
                    <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                        {attention.map(({ key, count, label, icon: Icon, to }) => (
                            <li key={key}>
                                <Link to={to} className="flex items-center gap-3 rounded-lg border border-admin-border-light bg-admin-surface-alt px-3 py-2.5 transition-colors hover:border-primary/40 hover:bg-primary-soft">
                                    <span className="grid size-9 shrink-0 place-items-center rounded-full bg-primary-tint text-primary"><Icon size={17} aria-hidden="true" /></span>
                                    <span className="text-small text-ink"><strong className="font-semibold">{count}</strong> {label}</span>
                                </Link>
                            </li>
                        ))}
                    </ul>
                )}
            </section>

            <div className="mt-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
                {cards.map((card) => (
                    <AdminQuickLink
                        key={card.label}
                        to={card.href}
                        icon={card.icon}
                        label={card.label}
                        value={card.value}
                        sub={card.sub}
                        highlight={card.highlight}
                    />
                ))}
            </div>

            <DashboardCharts orders={orders} />

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 mt-6">
                <div className="admin-table-shell p-4">
                    <div className="flex items-center gap-2 mb-3">
                        <Clock size={16} className="text-primary" strokeWidth={1.75} />
                        <h3 className="font-semibold text-ink text-sm">Recent Orders</h3>
                    </div>
                    {recentOrders.length === 0 ? (
                        <AdminEmptyState icon={ShoppingBag} title="No orders yet" />
                    ) : (
                        <ul className="divide-y divide-admin-border-light">
                            {recentOrders.map((order) => {
                                const status = normalizeStatus(order.status);
                                return (
                                    <li key={order.id}>
                                        <Link
                                            to={`${ADMIN_PATH}/orders?open=${encodeURIComponent(order.id)}`}
                                            className="flex items-center justify-between gap-3 py-2.5 hover:bg-admin-surface-alt -mx-1 px-1 rounded-lg transition-colors"
                                        >
                                            <div className="min-w-0">
                                                <p className="text-sm font-medium text-ink truncate">
                                                    {order.shipping?.name || order.email || shortOrderId(order.id)}
                                                </p>
                                                <p className="text-xs text-admin-muted mt-0.5">
                                                    {shortOrderId(order.id)} · {formatOrderDate(order.createdAt)}
                                                </p>
                                            </div>
                                            <div className="text-right shrink-0">
                                                <p className="text-sm font-semibold text-ink tabular-nums">{formatPrice(order.total)}</p>
                                                <AdminStatusPill tone={STATUS_TONE[displayStatus(order)] ?? STATUS_TONE[status] ?? 'default'}>
                                                    {getStatusLabel(isAwaitingPayment(order) ? 'awaiting_payment' : status)}
                                                </AdminStatusPill>
                                            </div>
                                        </Link>
                                    </li>
                                );
                            })}
                        </ul>
                    )}
                </div>

                <div className="admin-table-shell p-4">
                    <div className="flex items-center gap-2 mb-3">
                        <AlertTriangle size={16} className="text-primary" strokeWidth={1.75} />
                        <h3 className="font-semibold text-ink text-sm">Low Stock Alerts</h3>
                    </div>
                    {lowStock.length === 0 ? (
                        <AdminEmptyState icon={Package} title="All products well stocked" />
                    ) : (
                        <>
                            <ul className="divide-y divide-admin-border-light">
                                {lowStock.slice(0, 6).map((line) => (
                                    <li key={line.key}>
                                        <Link
                                            to={`${ADMIN_PATH}/products?stock=${encodeURIComponent(line.productId)}`}
                                            className="flex items-center justify-between gap-3 py-2.5 hover:bg-admin-surface-alt -mx-1 px-1 rounded-lg transition-colors"
                                        >
                                            <span className="min-w-0">
                                                <span className="block truncate text-sm font-medium text-ink">{line.title}</span>
                                                {line.size && <span className="block truncate text-xs text-admin-muted">{line.size}</span>}
                                            </span>
                                            <span className="shrink-0 whitespace-nowrap">
                                                <AdminStatusPill tone={line.stock <= 0 ? 'danger' : 'warning'}>
                                                    {line.stock <= 0 ? 'Sold out' : `${line.stock} left`}
                                                </AdminStatusPill>
                                            </span>
                                        </Link>
                                    </li>
                                ))}
                            </ul>
                            {lowStock.length > 6 && (
                                <Link to={`${ADMIN_PATH}/products?tab=low`} className="mt-2 inline-flex min-h-10 items-center text-sm font-medium text-primary hover:underline">See all {lowStock.length}</Link>
                            )}
                        </>
                    )}
                </div>
            </div>

            <div className="admin-table-shell p-4 mt-4">
                <div className="flex items-center gap-2 mb-3">
                    <TrendingUp size={16} className="text-primary" strokeWidth={1.75} />
                    <h3 className="font-semibold text-ink text-sm">Best Selling Products</h3>
                </div>
                {bestSellers.length === 0 ? (
                    <AdminEmptyState icon={TrendingUp} title="No sales data yet" />
                ) : (
                    <ul className="divide-y divide-admin-border-light">
                        {bestSellers.map((item, idx) => (
                            <li key={item.title + idx} className="flex items-center justify-between gap-3 py-2.5">
                                <div className="flex items-center gap-3 min-w-0">
                                    <span className="w-6 h-6 rounded-md bg-primary/8 text-primary text-xs font-semibold flex items-center justify-center shrink-0">
                                        {idx + 1}
                                    </span>
                                    <p className="text-sm font-medium text-ink truncate">{item.title}</p>
                                </div>
                                <div className="text-right shrink-0">
                                    <p className="text-sm font-semibold text-ink tabular-nums">{formatPrice(item.revenue)}</p>
                                    <p className="text-xs text-admin-muted mt-0.5">{item.quantity} sold</p>
                                </div>
                            </li>
                        ))}
                    </ul>
                )}
            </div>
        </div>
    );
}
