import { useEffect, useId, useState } from 'react';
import { Truck } from 'lucide-react';
import Button from '@/components/ui/Button';
import { RuleInput, fieldClass } from '@/components/admin/AdminFormUi';
import { api } from '@/services/api';

const COURIERS = ['Delhivery', 'Blue Dart', 'DTDC', 'India Post', 'Xpressbees', 'Ecom Express', 'Ekart', 'Shadowfax'];

const read = (order) => ({
    carrier: order.carrier || '',
    trackingNumber: order.trackingNumber || '',
    estimatedDelivery: /^\d{4}-\d{2}-\d{2}/.test(order.estimatedDelivery || '') ? order.estimatedDelivery.slice(0, 10) : '',
    adminNotes: order.adminNotes || '',
});

/**
 * "Parcel details" on an order: the courier, tracking number and expected date the customer sees on their order page and on
 * Track order, plus the shop's own private notes.
 */
export default function OrderShippingCard({ order, adminToken, onUpdated }) {
    const [form, setForm] = useState(() => read(order));
    const [saving, setSaving] = useState(false);
    const [message, setMessage] = useState({ type: '', text: '' });
    const listId = useId();
    const saved = read(order);
    const changed = Object.keys(saved).some((key) => form[key] !== saved[key]);

    // Another order, or fresh data for this one: show what is saved.
    useEffect(() => {
        setForm(read(order));
    }, [order.id, order.carrier, order.trackingNumber, order.estimatedDelivery, order.adminNotes]); // eslint-disable-line react-hooks/exhaustive-deps
    useEffect(() => setMessage({ type: '', text: '' }), [order.id]);

    const set = (key) => (event) => {
        setForm((f) => ({ ...f, [key]: event.target.value }));
        setMessage({ type: '', text: '' });
    };

    const save = async (event) => {
        event.preventDefault();
        setSaving(true);
        try {
            await api.put(`/api/orders/${order.id}/details`, form, adminToken);
            await onUpdated();
            setMessage({ type: 'success', text: 'Saved. The customer can see the parcel details on their order.' });
        } catch (err) {
            setMessage({ type: 'error', text: err instanceof Error ? err.message : 'Could not save' });
        } finally {
            setSaving(false);
        }
    };

    const label = 'mb-1.5 block text-xs font-semibold text-ink';

    return (
        <section className="rounded-xl border border-admin-border bg-admin-surface p-4" aria-label="Parcel details">
            <h3 className="mb-1 flex items-center gap-2 text-sm font-semibold text-ink"><Truck size={15} className="text-primary" aria-hidden="true" /> Parcel details</h3>
            <p className="mb-3 text-xs text-admin-muted">Add these when you hand the parcel to the courier. The customer sees them when they check the order.</p>
            <form onSubmit={save} className="grid gap-3 sm:grid-cols-2">
                <label className="block">
                    <span className={label}>Courier</span>
                    <input value={form.carrier} onChange={set('carrier')} list={listId} maxLength={100} placeholder="e.g. Delhivery" className={fieldClass} />
                    <datalist id={listId}>{COURIERS.map((name) => <option key={name} value={name} />)}</datalist>
                </label>
                <label className="block">
                    <span className={label}>Tracking number</span>
                    <RuleInput kind="sku" value={form.trackingNumber} onChange={set('trackingNumber')} placeholder="From the courier slip" className={fieldClass} />
                </label>
                <label className="block sm:col-span-2">
                    <span className={label}>Expected delivery date</span>
                    <input type="date" value={form.estimatedDelivery} onChange={set('estimatedDelivery')} min={String(order.createdAt || '').slice(0, 10) || undefined} className={fieldClass} />
                </label>
                <label className="block sm:col-span-2">
                    <span className={label}>Private notes (only you see these)</span>
                    <textarea value={form.adminNotes} onChange={set('adminNotes')} rows={2} maxLength={2000} className={fieldClass} placeholder="e.g. Customer asked to call before delivery" />
                </label>
                <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
                    <Button type="submit" size="sm" variant="turmeric" loading={saving} disabled={!changed}>Save parcel details</Button>
                    {message.text && <p role={message.type === 'error' ? 'alert' : 'status'} className={`text-xs ${message.type === 'error' ? 'text-danger' : 'text-success'}`}>{message.text}</p>}
                </div>
            </form>
        </section>
    );
}
