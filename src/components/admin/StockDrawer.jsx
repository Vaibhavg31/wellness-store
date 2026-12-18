import { useEffect, useState } from 'react';
import { Minus, Plus } from 'lucide-react';
import Drawer from '@/components/ui/Drawer';
import Button from '@/components/ui/Button';
import { RuleInput, fieldClass } from '@/components/admin/AdminFormUi';
import { api } from '@/services/api';
import { alertLevel, stockLines } from '@/utils/stock';

/**
 * "Update stock": the counts for each pack size in one small panel, so receiving goods does not mean opening the whole
 * product form. Only the stock changes.
 */
export default function StockDrawer({ product, token, onClose, onSaved }) {
    const [counts, setCounts] = useState({});
    // The stock level at or below which the shop is warned about this product (each product has its own).
    const [alert, setAlert] = useState('5');
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState('');
    // The last product is kept while the panel slides away, so it does not go blank.
    const [shown, setShown] = useState(product);

    useEffect(() => {
        if (!product) return;
        setShown(product);
        setCounts(Object.fromEntries(stockLines(product).map((line) => [line.key, String(line.stock)])));
        setAlert(String(alertLevel(product)));
        setError('');
    }, [product]);

    const lines = shown ? stockLines(shown) : [];
    const alertChanged = shown ? alert !== String(alertLevel(shown)) : false;
    const changed = alertChanged || lines.some((line) => counts[line.key] !== undefined && counts[line.key] !== String(line.stock));
    const set = (key, value) => setCounts((c) => ({ ...c, [key]: value }));
    const step = (key, by) => set(key, String(Math.max(0, (Number(counts[key]) || 0) + by)));

    const save = async (event) => {
        event.preventDefault();
        if (lines.some((line) => String(counts[line.key] ?? '').trim() === '')) {
            setError('Enter a number for every size (0 if it is sold out).');
            return;
        }
        if (alert.trim() === '' || !Number.isInteger(Number(alert)) || Number(alert) < 0) {
            setError('The alert level must be a whole number, 0 or more.');
            return;
        }
        setSaving(true);
        setError('');
        try {
            const body = shown.variants?.length
                ? { variants: lines.map((line) => ({ id: line.key, stock: Number(counts[line.key]) })), lowStockAlert: Number(alert) }
                : { stock: Number(counts[lines[0].key]), lowStockAlert: Number(alert) };
            await api.put(`/api/products/${shown.id}/stock`, body, token);
            await onSaved(shown);
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Could not save the stock');
        } finally {
            setSaving(false);
        }
    };

    return (
        <Drawer isOpen={Boolean(product)} onClose={onClose} title="Update stock" subtitle={shown?.title} confirmClose={changed && !saving} admin>
            <form onSubmit={save} className="space-y-4">
                <ul className="space-y-3">
                    {lines.map((line) => (
                        <li key={line.key} className="flex items-center justify-between gap-3 rounded-xl border border-admin-border bg-admin-surface-alt p-3">
                            <label htmlFor={`stock-${line.key}`} className="min-w-0 text-sm font-medium text-ink">{line.size || 'Units in stock'}</label>
                            <div className="flex shrink-0 items-center gap-1.5">
                                <button type="button" onClick={() => step(line.key, -1)} className="grid size-11 place-items-center rounded-lg border border-admin-border bg-white text-ink hover:border-primary" aria-label={`One less: ${line.size || shown.title}`}><Minus size={16} aria-hidden="true" /></button>
                                <RuleInput id={`stock-${line.key}`} kind="integer" type="number" min="0" value={counts[line.key] ?? ''} onChange={(e) => set(line.key, e.target.value)} className={`${fieldClass} h-11 !w-20 text-center`} />
                                <button type="button" onClick={() => step(line.key, 1)} className="grid size-11 place-items-center rounded-lg border border-admin-border bg-white text-ink hover:border-primary" aria-label={`One more: ${line.size || shown.title}`}><Plus size={16} aria-hidden="true" /></button>
                            </div>
                        </li>
                    ))}
                </ul>
                <div className="rounded-xl border border-admin-border bg-admin-surface-alt p-3">
                    <div className="flex items-center justify-between gap-3">
                        <label htmlFor="stock-alert" className="min-w-0 text-sm font-medium text-ink">Alert me at or below</label>
                        <RuleInput id="stock-alert" kind="integer" type="number" min="0" value={alert} onChange={(e) => setAlert(e.target.value)} className={`${fieldClass} h-11 !w-20 text-center`} />
                    </div>
                    <p className="mt-1.5 text-xs text-admin-muted">When a size of this product has this many left (or fewer), it shows under Low stock on the dashboard and in the product list. Each product keeps its own number.</p>
                </div>
                {error && <p role="alert" className="text-sm text-danger">{error}</p>}
                <div className="flex flex-wrap justify-end gap-2">
                    <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
                    <Button type="submit" variant="turmeric" loading={saving} disabled={!changed}>Save stock</Button>
                </div>
            </form>
        </Drawer>
    );
}
