import { useEffect, useState } from 'react';
import { Minus, Plus } from 'lucide-react';
import Drawer from '@/components/ui/Drawer';
import Button from '@/components/ui/Button';
import { RuleInput, fieldClass } from '@/components/admin/AdminFormUi';
import { api } from '@/services/api';
import { stockLines } from '@/utils/stock';

/**
 * "Update stock": the counts for each pack size in one small panel, so receiving goods does not mean opening the whole
 * product form. Only the stock changes.
 */
export default function StockDrawer({ product, token, onClose, onSaved }) {
    const [counts, setCounts] = useState({});
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState('');
    // The last product is kept while the panel slides away, so it does not go blank.
    const [shown, setShown] = useState(product);

    useEffect(() => {
        if (!product) return;
        setShown(product);
        setCounts(Object.fromEntries(stockLines(product).map((line) => [line.key, String(line.stock)])));
        setError('');
    }, [product]);

    const lines = shown ? stockLines(shown) : [];
    const changed = lines.some((line) => counts[line.key] !== undefined && counts[line.key] !== String(line.stock));
    const set = (key, value) => setCounts((c) => ({ ...c, [key]: value }));
    const step = (key, by) => set(key, String(Math.max(0, (Number(counts[key]) || 0) + by)));

    const save = async (event) => {
        event.preventDefault();
        if (lines.some((line) => String(counts[line.key] ?? '').trim() === '')) {
            setError('Enter a number for every size (0 if it is sold out).');
            return;
        }
        setSaving(true);
        setError('');
        try {
            const body = shown.variants?.length
                ? { variants: lines.map((line) => ({ id: line.key, stock: Number(counts[line.key]) })) }
                : { stock: Number(counts[lines[0].key]) };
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
                {error && <p role="alert" className="text-sm text-danger">{error}</p>}
                <div className="flex flex-wrap justify-end gap-2">
                    <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
                    <Button type="submit" variant="turmeric" loading={saving} disabled={!changed}>Save stock</Button>
                </div>
            </form>
        </Drawer>
    );
}
