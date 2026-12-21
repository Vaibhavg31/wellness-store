import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Download, FileSpreadsheet, FileText, RefreshCw } from 'lucide-react';
import { api } from '@/services/api';
import { useAdminAuth } from '@/contexts/AuthContext';
import { formatPrice, cn } from '@/utils/formatPrice';
import { quickRange } from '@/utils/reportDates';
import Button from '@/components/ui/Button';
import {
    AdminPageHeader,
    AdminTabs,
    AdminFilterBar,
    AdminSelect,
    AdminDateRange,
    AdminSummaryGrid,
    AdminTableShell,
    AdminLoadingState,
    AdminEmptyState,
    AdminErrorBanner,
} from '@/components/admin/AdminUi';

const TYPES = [
    { value: 'sales', label: 'Sales report', about: 'What was sold and earned, with profit worked out from your purchase costs.' },
    { value: 'orders', label: 'Order report', about: 'Every order placed, its status, and who cancelled and why.' },
    { value: 'purchases', label: 'Purchase report', about: 'Stock you bought, what it cost, and from whom.' },
    { value: 'stock', label: 'Stock report', about: 'What is on the shelf right now, with each product\'s alert level and value.' },
];

const GROUP_OPTIONS = [
    { value: '', label: 'Group: automatic' },
    { value: 'day', label: 'Group by day' },
    { value: 'week', label: 'Group by week' },
    { value: 'month', label: 'Group by month' },
];
const SOURCE_OPTIONS = [
    { value: '', label: 'Website and direct orders' },
    { value: 'website', label: 'Website orders only' },
    { value: 'direct', label: 'Direct orders only' },
];
const PAYMENT_OPTIONS = [
    { value: '', label: 'Cash on delivery and online' },
    { value: 'cod', label: 'Cash on delivery only' },
    { value: 'razorpay', label: 'Paid online only' },
];

const QUICK = [
    { key: 'today', label: 'Today' },
    { key: 'yesterday', label: 'Yesterday' },
    { key: 'week', label: 'This week' },
    { key: 'lastWeek', label: 'Last week' },
    { key: 'month', label: 'This month' },
    { key: 'lastMonth', label: 'Last month' },
    { key: 'last30', label: 'Last 30 days' },
    { key: 'year', label: 'This year' },
];

function show(value, kind) {
    if (value === null || value === undefined || value === '') return kind === 'text' ? '' : '–';
    if (kind === 'money') return formatPrice(value);
    if (kind === 'percent') return `${value}%`;
    if (kind === 'int') return Number(value).toLocaleString('en-IN');
    return String(value);
}

const STATUS_TONE = { Low: 'text-warning', 'Sold out': 'text-danger', Fine: 'text-primary' };

function Section({ section }) {
    const rows = section.rows;
    return (
        <section className="mb-6" aria-label={section.title}>
            <h2 className="text-base font-semibold text-ink">{section.title}</h2>
            {section.note && <p className="mt-0.5 text-xs text-admin-muted">{section.note}</p>}
            <AdminTableShell className="mt-2">
                {rows.length === 0 ? (
                    <AdminEmptyState title="Nothing in these dates" />
                ) : (
                    <div className="max-h-[32rem] overflow-auto" tabIndex={0} role="region" aria-label={`${section.title}, scrollable table`}>
                        <table className="w-full text-sm">
                            <thead className="sticky top-0 z-10">
                                <tr className="border-b border-admin-border bg-admin-surface-alt text-left">
                                    {section.columns.map((c) => (
                                        <th key={c.label} className={cn('whitespace-nowrap px-3 py-2.5 font-medium text-admin-muted', c.kind !== 'text' && 'text-right')}>{c.label}</th>
                                    ))}
                                </tr>
                            </thead>
                            <tbody>
                                {rows.map((row, i) => (
                                    <tr key={i} className="border-b border-admin-border/60 last:border-0">
                                        {row.map((cell, j) => {
                                            const col = section.columns[j];
                                            return (
                                                <td
                                                    key={j}
                                                    className={cn('px-3 py-2 align-top', col.kind === 'text' ? 'min-w-[8rem] text-ink' : 'whitespace-nowrap text-right tabular-nums', col.label === 'Status' && STATUS_TONE[cell])}
                                                >
                                                    {show(cell, col.kind)}
                                                </td>
                                            );
                                        })}
                                    </tr>
                                ))}
                            </tbody>
                            {section.totals && (
                                <tfoot>
                                    <tr className="border-t border-admin-border bg-admin-surface-alt font-semibold">
                                        {section.totals.map((cell, j) => (
                                            <td key={j} className={cn('px-3 py-2', section.columns[j].kind === 'text' ? 'text-ink' : 'whitespace-nowrap text-right tabular-nums')}>{show(cell, section.columns[j].kind)}</td>
                                        ))}
                                    </tr>
                                </tfoot>
                            )}
                        </table>
                    </div>
                )}
            </AdminTableShell>
        </section>
    );
}

export default function AdminReportsPage() {
    const { adminToken } = useAdminAuth();
    const first = quickRange('month');
    const [type, setType] = useState('sales');
    const [quick, setQuick] = useState('month');
    const [from, setFrom] = useState(first.from);
    const [to, setTo] = useState(first.to);
    const [group, setGroup] = useState('');
    const [source, setSource] = useState('');
    const [payment, setPayment] = useState('');
    const [report, setReport] = useState(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    const [downloading, setDownloading] = useState('');
    // What the report on screen was made from, so changing a filter shows that it needs "Generate" again.
    const [applied, setApplied] = useState('');
    const requestId = useRef(0);

    const hasDates = type !== 'stock';
    const hasOrderFilters = type === 'sales' || type === 'orders';

    const queryFor = useCallback((o) => {
        const p = new URLSearchParams();
        if (o.type !== 'stock') {
            p.set('from', o.from);
            p.set('to', o.to);
            if (o.group) p.set('group', o.group);
        }
        if (o.type === 'sales' || o.type === 'orders') {
            if (o.source) p.set('source', o.source);
            if (o.payment) p.set('payment', o.payment);
        }
        return p;
    }, []);

    const current = { type, from, to, group, source, payment };
    const currentKey = JSON.stringify(queryFor(current).toString());

    const generate = useCallback(async (o) => {
        const id = ++requestId.current;
        setLoading(true);
        setError('');
        try {
            const data = await api.get(`/api/reports/admin/${o.type}?${queryFor(o).toString()}`, adminToken);
            if (id !== requestId.current) return;
            setReport(data);
            setApplied(JSON.stringify(queryFor(o).toString()) + o.type);
        } catch (err) {
            if (id !== requestId.current) return;
            setError(err instanceof Error ? err.message : 'Could not build the report');
        } finally {
            if (id === requestId.current) setLoading(false);
        }
    }, [adminToken, queryFor]);

    // The first report, so the page is never an empty box.
    useEffect(() => {
        generate({ type: 'sales', from: first.from, to: first.to, group: '', source: '', payment: '' });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const stale = applied !== currentKey + type;
    const badDates = hasDates && (!from || !to || from > to);

    const pickType = (next) => {
        setType(next);
        setReport(null);
        generate({ ...current, type: next });
    };
    const pickQuick = (key) => {
        const r = quickRange(key);
        setQuick(key);
        setFrom(r.from);
        setTo(r.to);
        generate({ ...current, from: r.from, to: r.to });
    };

    const download = async (format) => {
        setDownloading(format);
        setError('');
        try {
            const p = queryFor(current);
            p.set('format', format);
            const name = report?.type === 'stock' ? 'chikit-stock-report' : `chikit-${type}-report-${from}-to-${to}`;
            await api.download(`/api/reports/admin/${type}?${p.toString()}`, adminToken, `${name}.${format}`);
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Download failed');
        } finally {
            setDownloading('');
        }
    };

    const stats = useMemo(() => (report?.cards ?? []).map((c, i) => ({
        label: c.label,
        value: show(c.value, c.kind),
        sub: c.hint,
        tone: ['turmeric', 'forest', 'blue', 'emerald', 'amber', 'default'][i % 6],
    })), [report]);

    const typeInfo = TYPES.find((t) => t.value === type);

    return (
        <div>
            <AdminPageHeader
                title="Reports"
                subtitle="Choose a report and the dates, press Generate, then download it as a spreadsheet or a PDF."
                actions={(
                    <>
                        <Button variant="outline" size="sm" onClick={() => download('csv')} disabled={Boolean(downloading) || loading || badDates || !report} aria-label="Download CSV">
                            <FileSpreadsheet size={15} /> {downloading === 'csv' ? 'Preparing…' : 'CSV'}
                        </Button>
                        <Button variant="outline" size="sm" onClick={() => download('pdf')} disabled={Boolean(downloading) || loading || badDates || !report} aria-label="Download PDF">
                            <FileText size={15} /> {downloading === 'pdf' ? 'Preparing…' : 'PDF'}
                        </Button>
                    </>
                )}
            />

            <AdminTabs label="Report type" value={type} onChange={pickType} tabs={TYPES.map((t) => ({ value: t.value, label: t.label }))} />
            <p className="-mt-2 mb-4 text-sm text-admin-muted">{typeInfo.about}</p>

            {hasDates && (
                <div className="mb-3 flex flex-wrap gap-1.5" role="group" aria-label="Quick dates">
                    {QUICK.map((q) => (
                        <button
                            key={q.key}
                            type="button"
                            onClick={() => pickQuick(q.key)}
                            aria-pressed={quick === q.key}
                            className={cn(
                                'min-h-9 rounded-full border px-3 text-sm font-medium transition-colors',
                                quick === q.key ? 'border-primary bg-primary-tint text-primary-deep' : 'border-admin-border bg-admin-surface text-ink hover:border-primary/50',
                            )}
                        >
                            {q.label}
                        </button>
                    ))}
                </div>
            )}

            <AdminFilterBar>
                {hasDates && (
                    <>
                        <AdminDateRange from={from} to={to} onFromChange={(e) => { setFrom(e.target.value); setQuick('custom'); }} onToChange={(e) => { setTo(e.target.value); setQuick('custom'); }} />
                        <AdminSelect aria-label="Group the table by" value={group} onChange={(e) => setGroup(e.target.value)} options={GROUP_OPTIONS} />
                    </>
                )}
                {hasOrderFilters && (
                    <>
                        <AdminSelect aria-label="Order type" value={source} onChange={(e) => setSource(e.target.value)} options={SOURCE_OPTIONS} />
                        <AdminSelect aria-label="Payment" value={payment} onChange={(e) => setPayment(e.target.value)} options={PAYMENT_OPTIONS} />
                    </>
                )}
                <Button size="sm" onClick={() => generate(current)} disabled={loading || badDates} variant={stale ? 'primary' : 'outline'}>
                    <RefreshCw size={15} className={loading ? 'animate-spin' : ''} /> {stale ? 'Generate report' : 'Refresh'}
                </Button>
            </AdminFilterBar>
            {badDates && <p className="mb-3 text-sm text-danger" role="alert">Choose a start date that is not after the end date.</p>}
            {stale && !loading && !badDates && report && <p className="mb-3 text-sm text-admin-muted">You changed the choices. Press Generate report to update the figures below. Downloads follow the choices above.</p>}

            <AdminErrorBanner message={error} onDismiss={() => setError('')} />

            {loading && !report ? <AdminLoadingState /> : report && (
                <div className={cn(loading && 'opacity-60 transition-opacity')} aria-busy={loading}>
                    <div className="mb-4">
                        <h2 className="text-lg font-semibold text-ink">{report.title}</h2>
                        <p className="text-sm text-admin-muted">{report.subtitle}</p>
                    </div>
                    <AdminSummaryGrid stats={stats} columns={report.cards.length >= 6 ? 3 : 4} />
                    {report.sections.map((s) => <Section key={s.key} section={s} />)}
                    <p className="mb-8 flex items-center gap-1.5 text-xs text-admin-muted"><Download size={13} aria-hidden /> Use the CSV or PDF buttons at the top to save this report.</p>
                </div>
            )}
        </div>
    );
}
