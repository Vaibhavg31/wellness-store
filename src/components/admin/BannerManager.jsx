import { useEffect, useState } from 'react';
import { Plus, Pencil, Trash2, Upload, X, Image as ImageIcon, Eye, EyeOff, ArrowUp, ArrowDown } from 'lucide-react';
import { api, imageUrl } from '@/services/api';
import { useAdminAuth } from '@/contexts/AuthContext';
import { useToast } from '@/contexts/ToastContext';
import Input from '@/components/ui/Input';
import Button from '@/components/ui/Button';
import Drawer from '@/components/ui/Drawer';
import { ImageUploadField } from '@/components/admin/ContentEditor';
import {
    AdminSummaryGrid,
    AdminTableShell,
    AdminLoadingState,
    AdminEmptyState,
    AdminIconButton,
    AdminStatusPill,
} from '@/components/admin/AdminUi';
import { useSingleFlight } from '@/hooks/useSingleFlight';
import { useDirtyOnOpen } from '@/hooks/useDirtyOnOpen';

const TARGET_LABELS = { slider: 'Full-width slider only', stacked: 'Stacked only', both: 'Both', product: 'This product page' };

function emptyForm(defaultTarget, productId) {
    return { title: '', subtitle: '', image: '', mobileImage: '', ctaLabel: '', ctaHref: '', order: 0, isEnabled: true, displayTarget: defaultTarget, productId: productId ?? null };
}

/**
 * Full banner CRUD (upload, edit, reorder, enable/disable), the same photo
 * library feeds both the "Banner Slider (Rotating)" and "Image Banners
 * (Stacked)" homepage sections, but each banner is independently tagged via
 * displayTarget ('slider' | 'stacked' | 'both' | 'product') so the two
 * homepage sections can show different photos instead of always repeating
 * the same set, and a 'product' banner never appears anywhere but the one
 * product page an admin attached it to.
 *
 * @param {'slider'|'stacked'} [filterTarget] When given, only banners tagged
 *   for this target (or 'both') are shown, and new banners default to this
 *   tag, used when this is embedded inside one specific section's row in
 *   Content Manager. Omit to manage every banner regardless of target.
 * @param {string} [productId] When given, this instance manages ONLY
 *   'product'-targeted banners scoped to this one product (used embedded in
 *   the product edit form), mutually exclusive with filterTarget, and hides
 *   the "Shows In" picker since the target is implied.
 */
export default function BannerManager({ filterTarget, productId }) {
    const { adminToken } = useAdminAuth();
    const { showToast } = useToast();
    const [banners, setBanners] = useState([]);
    const [loading, setLoading] = useState(true);
    const [modalOpen, setModalOpen] = useState(false);
    const [editing, setEditing] = useState(null);
    const [form, setForm] = useState(() => emptyForm(productId ? 'product' : (filterTarget ?? 'both'), productId));
    // Unsaved typing in the side panel: a tap outside, Esc or the × asks before closing.
    const formDirty = useDirtyOnOpen(modalOpen, form);
    const [uploading, setUploading] = useState(false);
    const [saving, setSaving] = useState(false);

    const fetchBanners = async () => {
        if (!adminToken) return;
        setLoading(true);
        try {
            const data = await api.get('/api/banners/admin/all', adminToken);
            setBanners(Array.isArray(data) ? data : []);
        } catch {
            setBanners([]);
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        fetchBanners();
    }, [adminToken]);

    const visibleBanners = (productId
        ? banners.filter((b) => b.displayTarget === 'product' && b.productId === productId)
        : filterTarget
            ? banners.filter((b) => b.displayTarget === filterTarget || b.displayTarget === 'both')
            : banners.filter((b) => b.displayTarget !== 'product')
    ).sort((a, b) => a.order - b.order);

    // Move one slide up/down by renumbering the list 1..n, so equal or gappy order numbers can never block a move.
    const move = async (banner, direction) => {
        if (!adminToken) return;
        const list = [...visibleBanners];
        const from = list.findIndex((b) => b.id === banner.id);
        const to = from + direction;
        if (to < 0 || to >= list.length) return;
        list.splice(to, 0, list.splice(from, 1)[0]);
        try {
            await Promise.all(list.map((b, i) => (b.order === i + 1 ? null : api.put(`/api/banners/${b.id}`, { order: i + 1 }, adminToken))));
        } catch (err) {
            showToast(err instanceof Error && err.message ? err.message : 'Could not move the banner', 'error');
        }
        fetchBanners();
    };

    const openNew = () => {
        setEditing(null);
        setForm({ ...emptyForm(productId ? 'product' : (filterTarget ?? 'both'), productId), order: visibleBanners.length + 1 });
        setModalOpen(true);
    };

    const openEdit = (banner) => {
        setEditing(banner);
        setForm({
            title: banner.title || '',
            subtitle: banner.subtitle || '',
            image: banner.image || '',
            mobileImage: banner.mobileImage || '',
            ctaLabel: banner.ctaLabel || '',
            ctaHref: banner.ctaHref || '',
            order: banner.order,
            isEnabled: banner.isEnabled,
            displayTarget: banner.displayTarget || 'both',
            productId: banner.productId ?? null,
        });
        setModalOpen(true);
    };

    const handleSave = useSingleFlight(async () => {
        if (!adminToken || !form.image) return;
        setSaving(true);
        try {
            if (editing) {
                await api.put(`/api/banners/${editing.id}`, form, adminToken);
            } else {
                await api.post('/api/banners', form, adminToken);
            }
            setModalOpen(false);
            fetchBanners();
        } catch (err) {
            showToast(err instanceof Error && err.message ? err.message : 'Could not save the banner', 'error');
        } finally {
            setSaving(false);
        }
    });

    const handleImageUpload = async (e) => {
        if (!adminToken || !e.target.files?.length) return;
        setUploading(true);
        try {
            const urls = await api.upload(Array.from(e.target.files), adminToken);
            if (urls[0]) setForm((prev) => ({ ...prev, image: urls[0] }));
        } catch (err) {
            showToast(err instanceof Error && err.message ? err.message : 'The picture could not be uploaded', 'error');
        } finally {
            setUploading(false);
            e.target.value = '';
        }
    };

    const handleDelete = async (id) => {
        if (!adminToken || !confirm('Delete this banner?')) return;
        try {
            await api.delete(`/api/banners/${id}`, adminToken);
        } catch (err) {
            showToast(err instanceof Error && err.message ? err.message : 'Could not delete the banner', 'error');
        }
        fetchBanners();
    };

    const toggleEnabled = async (banner) => {
        if (!adminToken) return;
        try {
            await api.put(`/api/banners/${banner.id}`, { isEnabled: !banner.isEnabled }, adminToken);
        } catch (err) {
            showToast(err instanceof Error && err.message ? err.message : 'Could not change the banner', 'error');
        }
        fetchBanners();
    };

    const enabledCount = visibleBanners.filter((b) => b.isEnabled).length;

    return (
        <div>
            <div className="flex items-center justify-between gap-4 mb-4">
                <p className="text-xs text-admin-muted">
                    {productId
                        ? 'Shown only on this product’s own page. Add as many as you like; they rotate automatically when there’s more than one.'
                        : filterTarget
                            ? `Showing banners tagged for this section (or "Both"). ${banners.length - visibleBanners.length > 0 ? `${banners.length - visibleBanners.length} more tagged for the other section or a product page only.` : ''}`
                            : 'Images shown here power both Full-width Banner Slider and Image Banners (Stacked). Product-page banners are managed from each product’s own edit screen.'}
                </p>
                <Button variant="turmeric" size="sm" onClick={openNew} className="gap-1.5 flex-shrink-0"><Plus size={14} /> Add Banner</Button>
            </div>

            <AdminSummaryGrid
                columns={3}
                stats={[
                    { label: 'Total banners', value: visibleBanners.length },
                    { label: 'Live', value: enabledCount, color: 'text-primary' },
                    { label: 'Hidden', value: visibleBanners.length - enabledCount, color: 'text-admin-muted' },
                ]}
            />

            <AdminTableShell>
                {loading ? (
                    <AdminLoadingState />
                ) : visibleBanners.length === 0 ? (
                    <AdminEmptyState
                        icon={ImageIcon}
                        title="No banners yet"
                        description="Add a banner to promote a brand campaign or festival sale"
                    />
                ) : (
                    <div className="overflow-x-auto">
                        <table className="w-full text-sm min-w-[700px]">
                            <thead>
                                <tr className="border-b border-admin-border text-left bg-admin-surface-alt">
                                    <th className="p-3 font-medium text-admin-muted w-24">Preview</th>
                                    <th className="p-3 font-medium text-admin-muted min-w-[160px]">Title</th>
                                    <th className="p-3 font-medium text-admin-muted w-28">Shows in</th>
                                    <th className="p-3 font-medium text-admin-muted w-24 text-center">Move</th>
                                    <th className="p-3 font-medium text-admin-muted w-24">Status</th>
                                    <th className="p-3 font-medium text-admin-muted w-20" />
                                </tr>
                            </thead>
                            <tbody>
                                {visibleBanners.map((banner) => (
                                    <tr key={banner.id} className="border-b border-admin-border-light hover:bg-admin-surface-alt/60">
                                        <td className="p-3">
                                            <img
                                                src={imageUrl(banner.image)}
                                                alt=""
                                                className="w-20 h-12 rounded-lg object-cover border border-admin-border bg-canvas-alt"
                                            />
                                        </td>
                                        <td className="p-3 align-top">
                                            <p className="font-display text-sm text-ink">{banner.title || 'Untitled'}</p>
                                            <p className="text-xs text-admin-muted mt-0.5">{banner.subtitle || ''}</p>
                                        </td>
                                        <td className="p-3 align-top">
                                            <span className="text-xs text-admin-muted">{TARGET_LABELS[banner.displayTarget] || 'Both'}</span>
                                        </td>
                                        <td className="p-3 align-top">
                                            <div className="flex items-center justify-center gap-1">
                                                <AdminIconButton onClick={() => move(banner, -1)} icon={ArrowUp} title="Move earlier" />
                                                <AdminIconButton onClick={() => move(banner, 1)} icon={ArrowDown} title="Move later" />
                                            </div>
                                        </td>
                                        <td className="p-3 align-top">
                                            <button type="button" role="switch" aria-checked={banner.isEnabled} aria-label={banner.isEnabled ? `Hide banner ${banner.title || ""}`.trim() : `Show banner ${banner.title || ""}`.trim()} title={banner.isEnabled ? "Live on the store. Click to hide" : "Hidden. Click to show"} onClick={() => toggleEnabled(banner)}>
                                                <AdminStatusPill tone={banner.isEnabled ? 'success' : 'muted'}>
                                                    {banner.isEnabled ? (<><Eye size={11} /> Live</>) : (<><EyeOff size={11} /> Hidden</>)}
                                                </AdminStatusPill>
                                            </button>
                                        </td>
                                        <td className="p-3 align-top">
                                            <div className="flex items-center gap-1">
                                                <AdminIconButton onClick={() => openEdit(banner)} icon={Pencil} variant="success" title="Edit" />
                                                <AdminIconButton onClick={() => handleDelete(banner.id)} icon={Trash2} variant="danger" title="Delete" />
                                            </div>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}
            </AdminTableShell>

            <Drawer isOpen={modalOpen} confirmClose={formDirty} onClose={() => setModalOpen(false)} title={editing ? 'Edit Banner' : 'Add Banner'} side="right" admin>
                <div className="space-y-4">
                    <div>
                        <label className="block text-xs tracking-[0.15em] uppercase text-admin-muted mb-2">Banner Image</label>
                        {form.image ? (
                            <div className="space-y-3">
                                <div className="relative inline-block">
                                    <img src={imageUrl(form.image)} alt="" className="w-full max-w-xs aspect-[21/8] object-cover rounded-xl border border-admin-border" />
                                    <button
                                        type="button"
                                        onClick={() => setForm({ ...form, image: '' })}
                                        className="absolute -top-2 -right-2 p-1 bg-danger text-white rounded-full hover:bg-danger/90"
                                    >
                                        <X size={12} />
                                    </button>
                                </div>
                                <div>
                                    <p className="text-[11px] text-admin-muted mb-1.5">How this looks on a phone:</p>
                                    <img src={imageUrl(form.mobileImage || form.image)} alt="" className={`w-full max-w-[12rem] object-cover rounded-xl border border-admin-border ${form.mobileImage ? "aspect-[4/5]" : "aspect-[16/10]"}`} />
                                </div>
                            </div>
                        ) : (
                            <label className="flex flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-admin-border bg-admin-surface-alt py-10 cursor-pointer hover:border-primary/30 hover:bg-primary/5 transition-colors">
                                <Upload size={24} className="text-admin-muted" />
                                <span className="text-sm text-admin-muted">{uploading ? 'Uploading…' : 'Click to upload image'}</span>
                                <span className="text-xs text-admin-muted px-4 text-center">
                                    Best size 1920×730px (a wide 21:8 banner). Other wide photos are cropped to fit, so keep
                                    important text away from the edges. JPG, PNG, WebP · max 5MB.
                                </span>
                                <input type="file" accept="image/*" className="hidden" onChange={handleImageUpload} disabled={uploading} />
                            </label>
                        )}
                        {form.image && (
                            <label className="inline-flex items-center gap-2 mt-3 text-xs text-primary cursor-pointer hover:text-primary-hover">
                                <Upload size={14} />
                                {uploading ? 'Uploading…' : 'Replace image'}
                                <input type="file" accept="image/*" className="hidden" onChange={handleImageUpload} disabled={uploading} />
                            </label>
                        )}
                    </div>
                    <ImageUploadField
                        label="Phone image (optional)"
                        hint="A portrait picture (about 1080×1350, 4:5) shown instead of the wide image on phones. Skip it and the wide image is cropped to fit."
                        value={form.mobileImage}
                        onChange={(v) => setForm((prev) => ({ ...prev, mobileImage: v }))}
                        adminToken={adminToken}
                    />
                    <Input label="Title (optional)" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="e.g. Festival sale is live" />
                    <Input label="Subtitle (optional)" value={form.subtitle} onChange={(e) => setForm({ ...form, subtitle: e.target.value })} placeholder="e.g. Up to 30% off" />
                    <Input label="Button label (optional)" value={form.ctaLabel} onChange={(e) => setForm({ ...form, ctaLabel: e.target.value })} placeholder="e.g. Shop the sale" />
                    <Input label="Link (optional)" value={form.ctaHref} onChange={(e) => setForm({ ...form, ctaHref: e.target.value })} placeholder="/shop" />
                    <Input label="Order" kind="integer" type="number" value={form.order} onChange={(e) => setForm({ ...form, order: Number(e.target.value) })} />
                    {productId ? (
                        <p className="text-xs text-admin-muted -mt-2">
                            This banner will only show on this product’s own page.
                        </p>
                    ) : (
                    <div>
                        <label className="block text-xs tracking-[0.15em] uppercase text-admin-muted mb-2">Shows In</label>
                        <select
                            value={form.displayTarget}
                            onChange={(e) => setForm({ ...form, displayTarget: e.target.value, productId: null })}
                            className="w-full px-4 py-3 bg-admin-surface-alt border border-line text-ink rounded-lg text-sm focus:outline-none focus:border-accent-ink focus:ring-1 focus:ring-accent-ink/30"
                        >
                            <option value="both">Both: slider and stacked</option>
                            <option value="slider">Full-width Banner Slider only</option>
                            <option value="stacked">Image Banners only (stacked)</option>
                        </select>
                    </div>
                    )}
                    <label className="flex items-center gap-2 text-sm">
                        <input type="checkbox" checked={form.isEnabled} onChange={(e) => setForm({ ...form, isEnabled: e.target.checked })} />
                        Live
                    </label>
                    <div className="sticky -bottom-5 sm:-bottom-6 pt-4 pb-2 bg-canvas border-t border-admin-border -mx-5 px-5 sm:-mx-6 sm:px-6 mt-6">
                        <Button variant="turmeric" className="w-full" onClick={handleSave} disabled={saving || !form.image}>
                            {saving ? 'Saving…' : 'Save Banner'}
                        </Button>
                    </div>
                </div>
            </Drawer>
        </div>
    );
}
