import { useEffect, useState, useMemo } from 'react';
import {
    Plus, Trash2, Tag,
    Percent, IndianRupee, Truck, Users, UserPlus, Repeat,
} from 'lucide-react';
import { api } from '@/services/api';
import { useAdminAuth } from '@/contexts/AuthContext';
import { useToast } from '@/contexts/ToastContext';
import { formatPrice } from '@/utils/formatPrice';
import { couponExample, couponHeadline, couponRules, couponStatus, toLocalInput } from '@/utils/couponText';
import { useSiteContent } from '@/contexts/SiteContentContext';
import { copyText } from '@/utils/copyText';
import Input from '@/components/ui/Input';
import Button from '@/components/ui/Button';
import Drawer from '@/components/ui/Drawer';
import {
    AdminPageHeader,
    AdminMenu,
    AdminSwitch,
    AdminFilterBar,
    AdminSearchInput,
    AdminTableShell,
    AdminLoadingState,
    AdminEmptyState,
} from '@/components/admin/AdminUi';
import { useSingleFlight } from '@/hooks/useSingleFlight';
import { useDirtyOnOpen } from '@/hooks/useDirtyOnOpen';

const EMPTY_FORM = {
    code: '',
    title: '',
    description: '',
    type: 'percent',
    value: 10,
    minOrderAmount: 0,
    maxDiscount: 0,
    maxUses: 0,
    maxUsesPerUser: 0,
    isEnabled: true,
    showOnWebsite: true,
    autoApply: false,
    onlineOnly: false,
    audience: 'everyone',
    minPreviousOrders: 1,
    startsAt: '',
    expiresAt: '',
};

const DELIVERY_MODES = [
    { value: 'public', title: 'Shown on the website', text: 'Listed under "Coupons for you" in the bag and at checkout, and on product pages. Anyone can tap to apply it.' },
    { value: 'hidden', title: 'Hidden code (campaigns)', text: 'Not listed anywhere. Only people you send the code to (email, WhatsApp, SMS, influencers) can use it, by typing it at checkout or opening your campaign link.' },
    { value: 'auto', title: 'Applied automatically', text: 'Added to the bag by itself when the customer qualifies (for example, free delivery above ₹1,500). No code to type.' },
];

const AUDIENCE_OPTIONS = [
    { value: 'everyone', label: 'Everyone', text: 'Any customer who meets the rules.', icon: Users },
    { value: 'new_customers', label: 'First order only', text: 'Only on a customer’s very first order. We check their account, email and mobile number, so a second account does not get it again.', icon: UserPlus },
    { value: 'returning_customers', label: 'Returning customers', text: 'A thank-you for people who have ordered before.', icon: Repeat },
];

/** One tap fills the form; every value can be changed before saving. */
const TEMPLATES = [
    { name: 'Welcome: first order', form: { code: 'WELCOME10', title: 'Welcome offer', description: '10% off on your first order', type: 'percent', value: 10, maxDiscount: 150, minOrderAmount: 499, audience: 'new_customers', maxUsesPerUser: 1 } },
    { name: '₹100 off', form: { code: 'SAVE100', title: '₹100 off', description: '₹100 off on bags of ₹999 or more', type: 'flat', value: 100, minOrderAmount: 999 } },
    { name: 'Free delivery', form: { code: 'FREEDEL', title: 'Free delivery', description: 'No delivery fee on this order', type: 'free_delivery', value: 0, minOrderAmount: 499 } },
    { name: 'Come back: 10% off', form: { code: 'COMEBACK10', title: 'Welcome back', description: 'A thank-you for ordering again', type: 'percent', value: 10, audience: 'returning_customers', minPreviousOrders: 1, maxUsesPerUser: 1 } },
];

const STATUS_STYLE = {
    live: 'bg-success-tint text-success', scheduled: 'bg-warning-tint text-warning', ended: 'bg-admin-surface-alt text-admin-muted',
    used: 'bg-admin-surface-alt text-admin-muted', off: 'bg-admin-surface-alt text-admin-muted',
};

const DELIVERY_LABEL = (c) => (c.autoApply ? 'Added to the bag automatically' : c.showOnWebsite ? 'Listed in the bag and checkout' : 'Hidden: only people you give the code to');

function StepTitle({ n, children }) {
    return (
        <h4 className="flex items-center gap-2 border-t border-admin-border-light pt-4 text-sm font-semibold text-ink">
            <span className="grid size-6 place-items-center rounded-full bg-primary text-xs text-white" aria-hidden="true">{n}</span>
            {children}
        </h4>
    );
}

function typeIcon(type) {
    if (type === 'free_delivery') return Truck;
    if (type === 'flat') return IndianRupee;
    return Percent;
}

export default function AdminCouponsPage() {
    const { adminToken } = useAdminAuth();
    const { showToast } = useToast();
    const [coupons, setCoupons] = useState([]);
    const [loading, setLoading] = useState(true);
    const [modalOpen, setModalOpen] = useState(false);
    const [editing, setEditing] = useState(null);
    const [form, setForm] = useState(EMPTY_FORM);
    // Unsaved typing in the side panel: a tap outside, Esc or the × asks before closing.
    const formDirty = useDirtyOnOpen(modalOpen, form);
    const [saving, setSaving] = useState(false);
    const [search, setSearch] = useState('');
    const [formError, setFormError] = useState('');
    const { content } = useSiteContent();
    const delivery = content.delivery ?? { fee: 0, freeThreshold: 0 };

    const filteredCoupons = useMemo(() => {
        const q = search.trim().toLowerCase();
        if (!q) return coupons;
        return coupons.filter((c) =>
            c.code?.toLowerCase().includes(q)
            || c.title?.toLowerCase().includes(q)
            || c.description?.toLowerCase().includes(q)
            || c.type?.toLowerCase().includes(q),
        );
    }, [coupons, search]);

    const fetchCoupons = async () => {
        if (!adminToken) return;
        setLoading(true);
        try {
            const data = await api.get('/api/coupons/admin/all', adminToken);
            setCoupons(data);
        } catch {
            setCoupons([]);
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        fetchCoupons();
    }, [adminToken]);

    const openNew = () => {
        setFormError('');
        setEditing(null);
        setForm(EMPTY_FORM);
        setModalOpen(true);
    };

    const openEdit = (coupon) => {
        setFormError('');
        setEditing(coupon);
        setForm({
            code: coupon.code,
            title: coupon.title,
            description: coupon.description || '',
            type: coupon.type,
            value: coupon.value,
            minOrderAmount: coupon.minOrderAmount || 0,
            maxDiscount: coupon.maxDiscount || 0,
            maxUses: coupon.maxUses || 0,
            maxUsesPerUser: coupon.maxUsesPerUser || 0,
            isEnabled: coupon.isEnabled !== false,
            showOnWebsite: coupon.showOnWebsite !== false,
            autoApply: coupon.autoApply === true,
            onlineOnly: coupon.onlineOnly === true,
            audience: coupon.audience || 'everyone',
            minPreviousOrders: coupon.minPreviousOrders || 1,
            startsAt: toLocalInput(coupon.startsAt),
            expiresAt: toLocalInput(coupon.expiresAt),
        });
        setModalOpen(true);
    };

    const handleSave = useSingleFlight(async () => {
        if (!adminToken) return;
        setFormError('');
        if (!form.code.trim()) return setFormError('Enter a coupon code, for example SAVE100.');
        if (form.type !== 'free_delivery' && !(Number(form.value) > 0)) return setFormError(form.type === 'percent' ? 'Enter the percentage off.' : 'Enter the amount off in rupees.');
        if (form.startsAt && form.expiresAt && new Date(form.expiresAt) <= new Date(form.startsAt)) return setFormError('The end date must be after the start date.');
        setSaving(true);
        try {
            const payload = {
                ...form,
                code: form.code.trim().toUpperCase(),
                title: form.title.trim() || couponHeadline(form),
                value: Number(form.value),
                minOrderAmount: Number(form.minOrderAmount),
                maxDiscount: Number(form.maxDiscount),
                maxUses: Number(form.maxUses),
                maxUsesPerUser: Number(form.maxUsesPerUser),
                minPreviousOrders: Math.max(1, Number(form.minPreviousOrders) || 1),
                startsAt: form.startsAt ? new Date(form.startsAt).toISOString() : '',
                expiresAt: form.expiresAt ? new Date(form.expiresAt).toISOString() : '',
            };
            if (editing) {
                await api.put(`/api/coupons/${editing.id}`, payload, adminToken);
            } else {
                await api.post('/api/coupons', payload, adminToken);
            }
            setModalOpen(false);
            showToast(editing ? 'Coupon saved' : 'Coupon created', 'success');
            fetchCoupons();
        } catch (err) {
            setFormError(err instanceof Error ? err.message : 'Failed to save coupon');
        } finally {
            setSaving(false);
        }
    });

    const handleToggle = async (coupon) => {
        if (!adminToken) return;
        try {
            await api.put(`/api/coupons/${coupon.id}/toggle`, {}, adminToken);
            fetchCoupons();
        } catch (err) {
            showToast(err instanceof Error ? err.message : 'Failed to update coupon', 'error');
        }
    };

    const handleDelete = async (coupon) => {
        if (!adminToken || !confirm(`Delete coupon ${coupon.code}? Past orders keep their discount history.`)) return;
        try {
            await api.delete(`/api/coupons/${coupon.id}`, adminToken);
            showToast('Coupon deleted', 'success');
            fetchCoupons();
        } catch (err) {
            showToast(err instanceof Error ? err.message : 'Failed to delete coupon', 'error');
        }
    };

    return (
        <div>
            <AdminPageHeader
                title="Coupons"
                subtitle={`${coupons.filter((c) => couponStatus(c).key === 'live').length} of ${coupons.length} ${coupons.length === 1 ? 'coupon' : 'coupons'} working now. One coupon per order; offer boxes, pairs and bundles are never discounted again.`}
                actions={<Button variant="turmeric" onClick={openNew}><Plus size={16} /> New coupon</Button>}
            />

            <AdminFilterBar>
                <AdminSearchInput
                    value={search}
                    onChange={setSearch}
                    placeholder="Search coupons…"
                />
            </AdminFilterBar>

            <AdminTableShell>
                {loading ? (
                    <AdminLoadingState />
                ) : filteredCoupons.length === 0 ? (
                    <AdminEmptyState
                        icon={Tag}
                        title={search.trim() ? 'No coupons match your search' : 'No coupons yet'}
                        description={search.trim() ? 'Try a different keyword' : 'Create your first offer code to boost sales'}
                    />
                ) : (
                    <div className="overflow-x-auto">
                        <table className="w-full min-w-[760px] text-sm">
                            <thead>
                                <tr className="border-b border-admin-border text-left bg-admin-surface-alt">
                                    <th className="p-4 font-medium text-admin-muted min-w-[180px]">Coupon</th>
                                    <th className="p-4 font-medium text-admin-muted min-w-[260px]">Customer gets</th>
                                    <th className="min-w-[140px] p-4 font-medium text-admin-muted">Used</th>
                                    <th className="w-32 p-4 font-medium text-admin-muted">Active</th>
                                    <th className="w-36 p-4"><span className="sr-only">Actions</span></th>
                                </tr>
                            </thead>
                            <tbody>
                                {filteredCoupons.map((coupon) => {
                                    const Icon = typeIcon(coupon.type);
                                    const stats = coupon.stats || {};
                                    return (
                                        <tr key={coupon.id} className="border-b border-admin-border-light hover:bg-admin-surface-alt/60">
                                            <td className="p-4 align-top">
                                                <div className="flex items-start gap-2">
                                                    <div className="w-8 h-8 rounded-lg bg-canvas-alt flex items-center justify-center flex-shrink-0 mt-0.5">
                                                        <Icon size={14} className="text-primary" />
                                                    </div>
                                                    <div className="min-w-0">
                                                        <p className="font-mono text-sm font-semibold text-ink tracking-wide">{coupon.code}</p>
                                                        <p className="mt-0.5 text-xs text-admin-muted">{coupon.title}</p>
                                                        <span className={`mt-1.5 inline-block rounded-full px-2 py-0.5 text-xs font-medium ${STATUS_STYLE[couponStatus(coupon).key]}`}>{couponStatus(coupon).label}</span>
                                                    </div>
                                                </div>
                                            </td>
                                            <td className="p-4 align-top">
                                                <p className="font-medium text-ink">{couponHeadline(coupon)}</p>
                                                <p className="mt-1 text-xs text-admin-muted">{couponRules(coupon).join(' · ') || 'No conditions'}</p>
                                                <p className="mt-1 text-xs text-admin-muted">{DELIVERY_LABEL(coupon)}</p>
                                            </td>
                                            <td className="p-4 align-top">
                                                {(stats.totalOrders || 0) > 0 ? (
                                                    <>
                                                        <p className="text-ink">{stats.totalOrders} {stats.totalOrders === 1 ? 'order' : 'orders'}</p>
                                                        <p className="text-xs text-admin-muted">{formatPrice(stats.totalDiscountGiven || 0)} given off</p>
                                                    </>
                                                ) : (
                                                    <p className="text-sm text-admin-muted">Not used yet</p>
                                                )}
                                            </td>
                                            <td className="p-4 align-top">
                                                <AdminSwitch checked={coupon.isEnabled} onChange={() => handleToggle(coupon)} onLabel="On" offLabel="Off" aria-label={`${coupon.isEnabled ? 'Turn off' : 'Turn on'} coupon ${coupon.code}`} />
                                            </td>
                                            <td className="p-4 align-top">
                                                <div className="flex items-center justify-end gap-1">
                                                    <Button variant="outline" size="sm" onClick={() => openEdit(coupon)}>Edit</Button>
                                                    <AdminMenu label={`More actions for ${coupon.code}`} items={[{ label: 'Delete', icon: Trash2, danger: true, onClick: () => handleDelete(coupon) }]} />
                                                </div>
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>
                )}
            </AdminTableShell>

            <Drawer
                isOpen={modalOpen}
                onClose={() => setModalOpen(false)}
                confirmClose={formDirty}
                title={editing ? 'Edit coupon' : 'New coupon'}
                side="right"
                wide
                admin
            >
                <div className="space-y-4">
                    {!editing && (
                        <div>
                            <p className="mb-2 text-xs font-semibold text-ink">Start from a ready-made offer (optional)</p>
                            <div className="flex flex-wrap gap-2">
                                {TEMPLATES.map((t) => (
                                    <button key={t.name} type="button" onClick={() => { setForm({ ...EMPTY_FORM, ...t.form }); setFormError(''); }} className="min-h-10 rounded-full border border-admin-border bg-white px-3 text-sm text-ink hover:border-primary">
                                        {t.name}
                                    </button>
                                ))}
                            </div>
                        </div>
                    )}

                    <section aria-label="What your customer gets" className="rounded-xl border border-primary/25 bg-primary/5 p-4" aria-live="polite">
                        <p className="text-xs font-semibold uppercase tracking-wider text-admin-muted">What your customer gets</p>
                        <p className="mt-1 text-lg font-semibold text-ink">{couponHeadline(form)}{form.code ? <span className="ml-2 font-mono text-sm text-primary">{form.code}</span> : null}</p>
                        <p className="mt-1 text-sm text-ink">{[...couponRules(form), DELIVERY_LABEL(form)].join(' · ')}</p>
                        <p className="mt-1 text-sm text-admin-muted">{couponExample(form, delivery)}</p>
                        {!form.isEnabled && <p className="mt-1 text-sm font-medium text-warning">Switched off: customers cannot use it until you switch it on.</p>}
                    </section>

                    <StepTitle n="1">The discount</StepTitle>
                    <div className="grid gap-4 sm:grid-cols-2">
                        <Input kind="code" label="Coupon code" value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })} placeholder="e.g. SAVE100" hint="What the customer types. Letters and numbers." />
                        <Input label="Name (optional)" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="e.g. Diwali offer" />
                    </div>
                    <div role="group" aria-label="Type of discount" className="grid grid-cols-3 gap-2">
                        {[
                            { value: 'percent', label: 'Percentage off', icon: Percent },
                            { value: 'flat', label: 'Rupees off', icon: IndianRupee },
                            { value: 'free_delivery', label: 'Free delivery', icon: Truck },
                        ].map(({ value, label, icon: TIcon }) => (
                            <button key={value} type="button" aria-pressed={form.type === value} onClick={() => setForm({ ...form, type: value })} className={`flex flex-col items-center gap-1 rounded-xl border p-3 text-center text-xs transition-colors ${form.type === value ? 'border-primary bg-primary/10 text-primary' : 'border-line hover:border-primary/40'}`}>
                                <TIcon size={16} aria-hidden="true" />
                                {label}
                            </button>
                        ))}
                    </div>
                    <div className="grid gap-4 sm:grid-cols-2">
                        {form.type !== 'free_delivery' && (
                            <Input kind={form.type === 'percent' ? 'percent' : 'integer'} label={form.type === 'percent' ? 'Percentage off (%)' : 'Amount off (₹)'} type="number" value={form.value} onChange={(e) => setForm({ ...form, value: Number(e.target.value) })} />
                        )}
                        {form.type === 'percent' && (
                            <Input label="Most it can take off (₹)" kind="integer" type="number" value={form.maxDiscount} onChange={(e) => setForm({ ...form, maxDiscount: Number(e.target.value) })} hint="0 = no limit" />
                        )}
                        <Input label="Smallest bag (₹)" kind="integer" type="number" value={form.minOrderAmount} onChange={(e) => setForm({ ...form, minOrderAmount: Number(e.target.value) })} hint="0 = any bag" />
                    </div>
                    <label className="block">
                        <span className="mb-1.5 block text-small font-medium text-ink">Line shown to customers (optional)</span>
                        <textarea value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} rows={2} maxLength={255} className="w-full rounded-lg border border-line px-4 py-3 text-sm" placeholder="e.g. 10% off on your first order" />
                    </label>

                    <StepTitle n="2">Who can use it, and when</StepTitle>
                    <div role="radiogroup" aria-label="Who can use this" className="grid gap-2">
                        {AUDIENCE_OPTIONS.map(({ value, label, text, icon: AIcon }) => (
                            <button key={value} type="button" role="radio" aria-checked={form.audience === value} onClick={() => setForm({ ...form, audience: value, ...(value === 'new_customers' ? { maxUsesPerUser: 1 } : {}) })} className={`flex items-start gap-3 rounded-xl border p-3 text-left transition-colors ${form.audience === value ? 'border-primary bg-primary/10' : 'border-line hover:border-primary/40'}`}>
                                <AIcon size={18} className="mt-0.5 shrink-0 text-primary" aria-hidden="true" />
                                <span><span className="block text-sm font-medium text-ink">{label}</span><span className="mt-0.5 block text-xs text-admin-muted">{text}</span></span>
                            </button>
                        ))}
                    </div>
                    {form.audience === 'returning_customers' && (
                        <Input kind="integer" label="Past orders needed" type="number" min="1" value={form.minPreviousOrders} onChange={(e) => setForm({ ...form, minPreviousOrders: Number(e.target.value) })} hint="1 = anyone who has ordered before. 3 = from their 4th order." />
                    )}
                    <div className="grid gap-4 sm:grid-cols-2">
                        {form.audience === 'new_customers' ? (
                            <p className="rounded-lg bg-admin-surface-alt p-3 text-sm text-ink">Each customer can use it <strong>once</strong>, on their first order.</p>
                        ) : (
                            <Input label="Times per customer" kind="integer" type="number" value={form.maxUsesPerUser} onChange={(e) => setForm({ ...form, maxUsesPerUser: Number(e.target.value) })} hint="0 = no limit" />
                        )}
                        <Input label="Total uses, all customers" kind="integer" type="number" value={form.maxUses} onChange={(e) => setForm({ ...form, maxUses: Number(e.target.value) })} hint="0 = no limit" />
                    </div>

                    <div className="grid sm:grid-cols-2 gap-4">
                        <Input label="Starts (optional)" type="datetime-local" value={form.startsAt} onChange={(e) => setForm({ ...form, startsAt: e.target.value })} />
                        <Input label="Ends (optional)" type="datetime-local" value={form.expiresAt} onChange={(e) => setForm({ ...form, expiresAt: e.target.value })} />
                    </div>

                    <StepTitle n="3">Where customers find it</StepTitle>
                    <fieldset>
                        <legend className="sr-only">How do customers get this coupon?</legend>
                        <div className="grid gap-2">
                            {DELIVERY_MODES.map(({ value, title, text }) => {
                                const mode = form.autoApply ? 'auto' : form.showOnWebsite ? 'public' : 'hidden';
                                return (
                                    <label key={value} className={`flex items-start gap-3 rounded-lg border p-3 text-sm cursor-pointer ${mode === value ? 'border-primary bg-primary/5' : 'border-admin-border'}`}>
                                        <input
                                            type="radio"
                                            name="coupon-delivery"
                                            className="mt-1"
                                            checked={mode === value}
                                            onChange={() => setForm({ ...form, autoApply: value === 'auto', showOnWebsite: value === 'public', ...(value === 'auto' ? { onlineOnly: false } : {}) })}
                                        />
                                        <span>
                                            <span className="block font-medium text-ink">{title}</span>
                                            <span className="block text-xs text-admin-muted mt-0.5">{text}</span>
                                        </span>
                                    </label>
                                );
                            })}
                        </div>
                    </fieldset>

                    {!form.autoApply && !form.showOnWebsite && form.code.trim() && (
                        <div className="rounded-lg border border-admin-border bg-canvas-alt px-3 py-3 text-xs text-admin-muted">
                            <p className="font-medium text-ink text-sm">Campaign link for this code</p>
                            <p className="mt-1">Put this link in your email, WhatsApp or SMS. The code is applied for the customer when they open it and have a product in the bag.</p>
                            <div className="mt-2 flex items-center gap-2">
                                <code className="min-w-0 flex-1 truncate rounded bg-surface px-2 py-1.5 text-ink">{`${window.location.origin}/?coupon=${form.code.trim().toUpperCase()}`}</code>
                                <Button
                                    type="button"
                                    size="sm"
                                    variant="outline"
                                    onClick={async () => { const ok = await copyText(`${window.location.origin}/?coupon=${form.code.trim().toUpperCase()}`); showToast(ok ? 'Link copied' : 'Could not copy. Select the link and copy it by hand.', ok ? 'success' : 'error'); }}
                                >
                                    Copy link
                                </Button>
                            </div>
                        </div>
                    )}

                    <label className="flex items-center gap-3 rounded-lg border border-admin-border p-3 text-sm">
                        <input type="checkbox" className="size-5 accent-primary" checked={form.onlineOnly} disabled={form.autoApply} onChange={(e) => setForm({ ...form, onlineOnly: e.target.checked })} />
                        <span><span className="block font-medium text-ink">Online payment only</span><span className="block text-xs text-admin-muted">{form.autoApply ? 'Not available for a coupon that is added automatically: it cannot know how the customer will pay yet.' : 'The coupon gives nothing when the customer pays cash on delivery.'}</span></span>
                    </label>

                    <label className="flex items-center gap-3 rounded-lg border border-admin-border p-3 text-sm">
                        <input type="checkbox" className="size-5 accent-primary" checked={form.isEnabled} onChange={(e) => setForm({ ...form, isEnabled: e.target.checked })} />
                        <span><span className="block font-medium text-ink">Switched on</span><span className="block text-xs text-admin-muted">Customers can use this code</span></span>
                    </label>

                    <div className="sticky -bottom-5 sm:-bottom-6 pt-4 pb-2 bg-canvas border-t border-admin-border -mx-5 px-5 sm:-mx-6 sm:px-6 mt-6">
                        {formError && <p role="alert" className="mb-2 rounded-lg bg-danger-tint px-3 py-2 text-sm text-danger">{formError}</p>}
                        <Button variant="turmeric" className="w-full" onClick={handleSave} disabled={saving}>
                            {saving ? 'Saving…' : editing ? 'Save coupon' : 'Create coupon'}
                        </Button>
                    </div>
                </div>
            </Drawer>
        </div>
    );
}
