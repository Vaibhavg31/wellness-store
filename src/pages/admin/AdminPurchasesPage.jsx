import { useCallback, useEffect, useMemo, useState } from 'react';
import { PackagePlus, Undo2, ArrowRight } from 'lucide-react';
import { api } from '@/services/api';
import { useAdminAuth } from '@/contexts/AuthContext';
import { useToast } from '@/contexts/ToastContext';
import { formatPrice, cn } from '@/utils/formatPrice';
import Button from '@/components/ui/Button';
import { FormLabel, RuleInput, fieldClass } from '@/components/admin/AdminFormUi';
import ProductSearchSelect from '@/components/admin/ProductSearchSelect';
import {
    AdminPageHeader,
    AdminFilterBar,
    AdminSearchInput,
    AdminDateRange,
    AdminClearButton,
    AdminSwitch,
    AdminTableShell,
    AdminLoadingState,
    AdminEmptyState,
    AdminErrorBanner,
} from '@/components/admin/AdminUi';
import { useSingleFlight } from '@/hooks/useSingleFlight';

const today = () => new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);
const money = (n) => formatPrice(Math.round(Number(n || 0) * 100) / 100);
/** A cost of one bottle keeps its paise (₹83.33), never rounded to whole rupees. */
const perBottle = (n) => {
    const v = Math.round(Number(n || 0) * 100) / 100;
    return `₹${v.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
};

const BLANK = { mode: 'box', boxes: '', unitsPerBox: '', boxPrice: '', quantity: '', unitPrice: '', extraCost: '' };

/** The numbers are ready for a preview only when every box (or bottle) field has a value. */
function readyToPreview(f) {
    const filled = (v) => String(v).trim() !== '';
    return f.mode === 'box' ? filled(f.boxes) && filled(f.unitsPerBox) && filled(f.boxPrice) : filled(f.quantity) && filled(f.unitPrice);
}

function Row({ label, value, strong, hint }) {
    return (
        <div className="flex items-baseline justify-between gap-3 py-1.5">
            <dt className="text-sm text-admin-muted">{label}{hint && <span className="block text-[11px] leading-snug">{hint}</span>}</dt>
            <dd className={cn('text-right text-sm tabular-nums', strong ? 'text-base font-semibold text-ink' : 'text-ink')}>{value}</dd>
        </div>
    );
}

function Preview({ form, preview, error, loading, product, sizeChosen }) {
    if (!product) return <p className="text-sm text-admin-muted">Choose a product to start. The cost of one bottle, the new average price and your profit show up here as you type.</p>;
    if (!sizeChosen) return <p className="text-sm text-admin-muted">This product has pack sizes. Choose the size you bought.</p>;
    if (!readyToPreview(form)) return <p className="text-sm text-admin-muted">Fill in the numbers on the left to see what one bottle really costs.</p>;
    if (error) return <p className="text-sm text-danger" role="alert">{error}</p>;
    if (!preview) return <p className="text-sm text-admin-muted">Working it out…</p>;
    const p = preview;
    const known = p.avgBefore > 0;
    const change = known && p.avgAfter !== p.avgBefore ? ((p.avgAfter - p.avgBefore) / p.avgBefore) * 100 : 0;
    return (
        <div className={cn('transition-opacity', loading && 'opacity-60')} aria-live="polite">
            <p className="rounded-lg bg-primary-tint px-3 py-2 text-sm text-primary-deep">
                {p.mode === 'box'
                    ? <>{p.boxes} box{p.boxes === 1 ? '' : 'es'} of {p.unitsPerBox} = <strong>{p.quantity} bottles</strong>. {money(p.boxPrice)} ÷ {p.unitsPerBox} = <strong>{perBottle(p.boxPrice / p.unitsPerBox)}</strong> a bottle{p.extraCost > 0 ? ', before the extra cost' : ''}.</>
                    : <><strong>{p.quantity} bottles</strong> at {perBottle(p.goodsCost / p.quantity)} each.</>}
            </p>
            <dl className="mt-2 divide-y divide-admin-border/60">
                <Row label="Total paid" value={money(p.totalCost)} hint={p.extraCost > 0 ? `${money(p.goodsCost)} for the goods + ${money(p.extraCost)} extra` : undefined} />
                <Row label="Real cost of one bottle" value={perBottle(p.unitCost)} strong hint={p.extraCost > 0 ? 'Extra cost shared over every bottle' : undefined} />
                {known && <Row label="Old average cost on the shelf" value={perBottle(p.avgBefore)} />}
                {p.lastCost > 0 && <Row label="Cost of the last purchase" value={perBottle(p.lastCost)} />}
                <Row
                    label={form.addToStock ? 'New average cost of one bottle' : 'Average cost (unchanged, not added to stock)'}
                    value={<>{perBottle(p.avgAfter)}{change !== 0 && <span className={cn('ml-1.5 text-xs', change > 0 ? 'text-danger' : 'text-primary')}>{change > 0 ? '▲' : '▼'} {Math.abs(Math.round(change * 10) / 10)}%</span>}</>}
                    strong
                    hint={known && form.addToStock ? `${p.stockBefore} bottles at ${perBottle(p.avgBefore)} and ${p.quantity} at ${perBottle(p.unitCost)}` : (form.addToStock ? 'This is the first cost on record for this product' : undefined)}
                />
                <Row label="Bottles on the shelf" value={<>{p.stockBefore} <ArrowRight size={12} className="mx-0.5 inline" aria-hidden />{p.stockAfter}</>} />
                {p.sellingPrice > 0 && (
                    <>
                        <Row label="Selling price" value={money(p.sellingPrice)} />
                        <Row label="Profit per bottle at this cost" value={p.margin.known ? `${perBottle(p.margin.profit)} (${p.margin.percent}%)` : '–'} />
                        <Row label="Profit per bottle at the average" value={p.marginOnAverage.known ? `${perBottle(p.marginOnAverage.profit)} (${p.marginOnAverage.percent}%)` : '–'} />
                    </>
                )}
            </dl>
            {p.margin.known && p.margin.profit < 0 && <p className="mt-2 rounded-lg bg-danger-tint px-3 py-2 text-sm text-danger">At this cost, each bottle sells for less than it costs.</p>}
        </div>
    );
}

export default function AdminPurchasesPage() {
    const { adminToken } = useAdminAuth();
    const { showToast } = useToast();
    const [products, setProducts] = useState([]);
    const [productId, setProductId] = useState('');
    const [variantId, setVariantId] = useState('');
    const [fields, setFields] = useState(BLANK);
    const [addToStock, setAddToStock] = useState(true);
    const [purchasedOn, setPurchasedOn] = useState(today());
    const [supplier, setSupplier] = useState('');
    const [reference, setReference] = useState('');
    const [note, setNote] = useState('');
    const [preview, setPreview] = useState(null);
    const [previewError, setPreviewError] = useState('');
    const [previewing, setPreviewing] = useState(false);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState('');
    const [list, setList] = useState([]);
    const [loading, setLoading] = useState(true);
    const [search, setSearch] = useState('');
    const [from, setFrom] = useState('');
    const [to, setTo] = useState('');

    const product = useMemo(() => products.find((p) => p.id === productId) || null, [products, productId]);
    const sizes = product?.variants ?? [];
    const sizeChosen = sizes.length === 0 || sizes.some((v) => v.id === variantId);
    const form = { ...fields, addToStock };

    const loadList = useCallback(async () => {
        const p = new URLSearchParams();
        if (search.trim()) p.set('q', search.trim());
        if (from) p.set('from', from);
        if (to) p.set('to', to);
        try {
            setList(await api.get(`/api/purchases/admin?${p.toString()}`, adminToken));
            setError('');
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Could not load purchases');
        } finally {
            setLoading(false);
        }
    }, [adminToken, search, from, to]);

    useEffect(() => {
        api.get('/api/products/admin/all', adminToken).then(setProducts).catch(() => setProducts([]));
    }, [adminToken]);

    useEffect(() => {
        const t = setTimeout(loadList, 250);
        return () => clearTimeout(t);
    }, [loadList]);

    const set = (key) => (e) => setFields((f) => ({ ...f, [key]: e.target.value }));

    // The live working-out: asked of the server (it knows the stock and the average cost on the shelf), a moment after typing stops.
    useEffect(() => {
        if (!product || !sizeChosen || !readyToPreview(fields)) { setPreview(null); setPreviewError(''); return undefined; }
        let current = true;
        const t = setTimeout(async () => {
            setPreviewing(true);
            try {
                const data = await api.post('/api/purchases/admin/preview', { productId, variantId, ...fields, addToStock }, adminToken);
                if (!current) return;
                setPreview(data);
                setPreviewError('');
            } catch (err) {
                if (!current) return;
                setPreview(null);
                setPreviewError(err instanceof Error ? err.message : 'Could not work it out');
            } finally {
                if (current) setPreviewing(false);
            }
        }, 350);
        return () => { current = false; clearTimeout(t); };
    }, [product, productId, variantId, sizeChosen, fields, addToStock, adminToken]);

    const save = useSingleFlight(async (event) => {
        event.preventDefault();
        if (!product) { setError('Choose the product you bought.'); return; }
        if (!sizeChosen) { setError('Choose the pack size you bought.'); return; }
        if (!readyToPreview(fields)) { setError(fields.mode === 'box' ? 'Enter the boxes, the bottles in a box and the price of a box.' : 'Enter the number of bottles and the price of one bottle.'); return; }
        if (previewError) { setError(previewError); return; }
        setSaving(true);
        setError('');
        try {
            await api.post('/api/purchases/admin', { productId, variantId, ...fields, addToStock, purchasedOn, supplier, reference, note }, adminToken);
            showToast(addToStock ? 'Purchase saved and stock updated' : 'Purchase saved', 'success');
            setFields((f) => ({ ...BLANK, mode: f.mode }));
            setReference('');
            setNote('');
            setPreview(null);
            // The stock of the product just changed, so the next preview starts from the new numbers.
            api.get('/api/products/admin/all', adminToken).then(setProducts).catch(() => {});
            await loadList();
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Could not save the purchase');
        } finally {
            setSaving(false);
        }
    });

    // Only the newest purchase of each product (or pack size) can be undone, so the stock and the average cost go back exactly.
    const newestId = useMemo(() => {
        const best = new Map();
        for (const p of list) {
            const key = `${p.productId}|${p.variantId}`;
            const cur = best.get(key);
            if (!cur || p.createdAt > cur.createdAt || (p.createdAt === cur.createdAt && p.id > cur.id)) best.set(key, p);
        }
        return new Set([...best.values()].map((p) => p.id));
    }, [list]);

    const undo = async (p) => {
        const what = p.addedToStock ? `Undo this purchase? The ${p.quantity} bottles come off the stock again and the average cost goes back.` : 'Undo this purchase? It was not added to stock, so only the record is removed.';
        if (!confirm(what)) return;
        try {
            await api.delete(`/api/purchases/admin/${p.id}`, adminToken);
            showToast('Purchase undone', 'success');
            api.get('/api/products/admin/all', adminToken).then(setProducts).catch(() => {});
            await loadList();
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Could not undo the purchase');
        }
    };

    const filtered = Boolean(search || from || to);
    const totals = useMemo(() => ({ spent: list.reduce((s, p) => s + p.totalCost, 0), bottles: list.reduce((s, p) => s + p.quantity, 0) }), [list]);

    return (
        <div>
            <AdminPageHeader
                title="Purchases"
                subtitle="Record stock you buy. Enter the price of a box and how many bottles it holds, and the real cost of one bottle is worked out for you."
            />
            <AdminErrorBanner message={error} onDismiss={() => setError('')} />

            <form onSubmit={save} className="mb-8 grid gap-5 rounded-2xl border border-admin-border bg-admin-surface p-4 sm:p-5 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]" noValidate>
                <div className="space-y-4">
                    <div>
                        <FormLabel required>Product</FormLabel>
                        <ProductSearchSelect
                            products={products}
                            value={productId}
                            onChange={(id) => { setProductId(id); setVariantId(''); }}
                            placeholder="Search the product you bought…"
                            publishedOnly={false}
                        />
                    </div>
                    {sizes.length > 0 && (
                        <div>
                            <FormLabel required>Pack size</FormLabel>
                            <select value={variantId} onChange={(e) => setVariantId(e.target.value)} className={cn(fieldClass, 'cursor-pointer')}>
                                <option value="">Choose a size…</option>
                                {sizes.map((v) => <option key={v.id} value={v.id}>{v.label} ({v.stock ?? 0} on the shelf)</option>)}
                            </select>
                        </div>
                    )}

                    <div role="group" aria-label="How did you buy it" className="inline-flex rounded-full border border-admin-border bg-admin-surface-alt p-0.5">
                        {[['box', 'By the box'], ['unit', 'By the bottle']].map(([value, label]) => (
                            <button
                                key={value}
                                type="button"
                                aria-pressed={fields.mode === value}
                                onClick={() => setFields((f) => ({ ...f, mode: value }))}
                                className={cn('min-h-9 rounded-full px-4 text-sm font-medium transition-colors', fields.mode === value ? 'bg-primary text-white' : 'text-ink hover:bg-white')}
                            >
                                {label}
                            </button>
                        ))}
                    </div>

                    {fields.mode === 'box' ? (
                        <div className="grid gap-3 sm:grid-cols-3">
                            <div><FormLabel required>Boxes bought</FormLabel><RuleInput kind="integer" type="number" min="1" inputMode="numeric" value={fields.boxes} onChange={set('boxes')} className={fieldClass} placeholder="e.g. 5" /></div>
                            <div><FormLabel required>Bottles in one box</FormLabel><RuleInput kind="integer" type="number" min="1" inputMode="numeric" value={fields.unitsPerBox} onChange={set('unitsPerBox')} className={fieldClass} placeholder="e.g. 12" /></div>
                            <div><FormLabel required>Price of one box (₹)</FormLabel><RuleInput kind="amount" type="number" min="0" inputMode="decimal" value={fields.boxPrice} onChange={set('boxPrice')} className={fieldClass} placeholder="e.g. 1200" /></div>
                        </div>
                    ) : (
                        <div className="grid gap-3 sm:grid-cols-2">
                            <div><FormLabel required>Bottles bought</FormLabel><RuleInput kind="integer" type="number" min="1" inputMode="numeric" value={fields.quantity} onChange={set('quantity')} className={fieldClass} placeholder="e.g. 60" /></div>
                            <div><FormLabel required>Price of one bottle (₹)</FormLabel><RuleInput kind="amount" type="number" min="0" inputMode="decimal" value={fields.unitPrice} onChange={set('unitPrice')} className={fieldClass} placeholder="e.g. 100" /></div>
                        </div>
                    )}

                    <div className="grid gap-3 sm:grid-cols-2">
                        <div>
                            <FormLabel>Extra cost for the whole purchase (₹)</FormLabel>
                            <RuleInput kind="amount" type="number" min="0" inputMode="decimal" value={fields.extraCost} onChange={set('extraCost')} className={fieldClass} placeholder="Freight, loading… (optional)" />
                        </div>
                        <div>
                            <FormLabel required>Date bought</FormLabel>
                            <input type="date" value={purchasedOn} max={today()} onChange={(e) => setPurchasedOn(e.target.value)} className={fieldClass} />
                        </div>
                        <div>
                            <FormLabel>Supplier</FormLabel>
                            <input type="text" maxLength={150} value={supplier} onChange={(e) => setSupplier(e.target.value)} className={fieldClass} placeholder="Who you bought from (optional)" />
                        </div>
                        <div>
                            <FormLabel>Bill number</FormLabel>
                            <input type="text" maxLength={100} value={reference} onChange={(e) => setReference(e.target.value)} className={fieldClass} placeholder="e.g. Bill no. 1042" />
                        </div>
                    </div>
                    <div>
                        <FormLabel>Note</FormLabel>
                        <input type="text" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} className={fieldClass} placeholder="e.g. Paid by bank transfer" />
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-admin-surface-alt px-3 py-2">
                        <div>
                            <p className="text-sm font-medium text-ink">Add these bottles to the stock now</p>
                            <p className="text-xs text-admin-muted">Turn off to only record the bill, for stock you already counted in.</p>
                        </div>
                        <AdminSwitch checked={addToStock} onChange={() => setAddToStock((v) => !v)} onLabel="Yes" offLabel="No" aria-label="Add these bottles to the stock now" />
                    </div>
                </div>

                <div className="flex flex-col rounded-xl border border-admin-border bg-white p-4">
                    <h2 className="mb-2 text-base font-semibold text-ink">What it works out to</h2>
                    <Preview form={form} preview={preview} error={previewError} loading={previewing} product={product} sizeChosen={sizeChosen} />
                    <div className="mt-auto pt-4">
                        <Button type="submit" disabled={saving || !product || !sizeChosen || !readyToPreview(fields) || Boolean(previewError)} className="w-full sm:w-auto">
                            <PackagePlus size={16} /> {saving ? 'Saving…' : addToStock ? 'Save purchase and add stock' : 'Save purchase'}
                        </Button>
                    </div>
                </div>
            </form>

            <h2 className="mb-2 text-base font-semibold text-ink">Past purchases</h2>
            <AdminFilterBar>
                <AdminSearchInput value={search} onChange={setSearch} placeholder="Search product, supplier or bill number…" />
                <AdminDateRange from={from} to={to} onFromChange={(e) => setFrom(e.target.value)} onToChange={(e) => setTo(e.target.value)} />
                {filtered && <AdminClearButton onClick={() => { setSearch(''); setFrom(''); setTo(''); }} />}
            </AdminFilterBar>

            {loading ? <AdminLoadingState /> : (
                <AdminTableShell>
                    {list.length === 0 ? (
                        <AdminEmptyState icon={PackagePlus} title={filtered ? 'No purchases match' : 'No purchases yet'} description={filtered ? 'Try other dates or words.' : 'Add your first purchase above. The cost of each bottle then shows up in the reports.'} />
                    ) : (
                        <div className="overflow-x-auto">
                            <table className="w-full min-w-[860px] text-sm">
                                <thead>
                                    <tr className="border-b border-admin-border bg-admin-surface-alt text-left">
                                        <th className="px-3 py-2.5 font-medium text-admin-muted">Date</th>
                                        <th className="px-3 py-2.5 font-medium text-admin-muted">Product</th>
                                        <th className="px-3 py-2.5 font-medium text-admin-muted">Bought</th>
                                        <th className="px-3 py-2.5 text-right font-medium text-admin-muted">Total paid</th>
                                        <th className="px-3 py-2.5 text-right font-medium text-admin-muted">One bottle</th>
                                        <th className="px-3 py-2.5 text-right font-medium text-admin-muted">Average cost</th>
                                        <th className="px-3 py-2.5"><span className="sr-only">Actions</span></th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {list.map((p) => (
                                        <tr key={p.id} className="border-b border-admin-border/60 align-top last:border-0">
                                            <td className="whitespace-nowrap px-3 py-2.5 tabular-nums">{p.purchasedOn}</td>
                                            <td className="px-3 py-2.5">
                                                <p className="font-medium text-ink">{p.productTitle}{p.variantLabel && ` · ${p.variantLabel}`}</p>
                                                <p className="text-xs text-admin-muted">{[p.supplier, p.reference && `Bill ${p.reference}`].filter(Boolean).join(' · ') || ' '}</p>
                                            </td>
                                            <td className="px-3 py-2.5">
                                                {p.mode === 'box' ? `${p.boxes} × ${p.unitsPerBox} = ${p.quantity}` : p.quantity} bottles
                                                {p.mode === 'box' && <p className="text-xs text-admin-muted">{money(p.boxPrice)} a box</p>}
                                                {!p.addedToStock && <p className="text-xs text-warning">Not added to stock</p>}
                                            </td>
                                            <td className="px-3 py-2.5 text-right tabular-nums">{money(p.totalCost)}{p.extraCost > 0 && <p className="text-xs text-admin-muted">incl. {money(p.extraCost)} extra</p>}</td>
                                            <td className="px-3 py-2.5 text-right font-medium tabular-nums">{perBottle(p.unitCost)}</td>
                                            <td className="px-3 py-2.5 text-right tabular-nums">
                                                {perBottle(p.avgCostAfter)}
                                                {p.avgCostBefore > 0 && p.avgCostBefore !== p.avgCostAfter && <p className="text-xs text-admin-muted">was {perBottle(p.avgCostBefore)}</p>}
                                            </td>
                                            <td className="px-3 py-2.5 text-right">
                                                {newestId.has(p.id) && (
                                                    <button type="button" onClick={() => undo(p)} className="inline-flex min-h-9 items-center gap-1 rounded-lg px-2 text-xs font-medium text-admin-muted hover:bg-admin-surface-alt hover:text-danger" title="Undo this purchase (only the newest one of a product can be undone)">
                                                        <Undo2 size={14} /> Undo
                                                    </button>
                                                )}
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                                <tfoot>
                                    <tr className="border-t border-admin-border bg-admin-surface-alt font-semibold">
                                        <td className="px-3 py-2" colSpan={2}>{list.length} purchase{list.length === 1 ? '' : 's'}</td>
                                        <td className="px-3 py-2">{totals.bottles.toLocaleString('en-IN')} bottles</td>
                                        <td className="px-3 py-2 text-right tabular-nums">{money(totals.spent)}</td>
                                        <td className="px-3 py-2" colSpan={3} />
                                    </tr>
                                </tfoot>
                            </table>
                        </div>
                    )}
                </AdminTableShell>
            )}
        </div>
    );
}
