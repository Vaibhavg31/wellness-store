import { useEffect, useMemo, useState, useRef } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
    AlertCircle,
    Boxes,
    ChevronLeft,
    ChevronRight,
    CreditCard,
    Eye,
    ImageIcon,
    Layers,
    ListChecks,
    Package,
    Plus,
    ShieldCheck,
    Sparkles,
    Star,
    Tag,
    Trash2,
    Upload,
    X,
    ChevronDown,
} from 'lucide-react';
import { api, imageUrl } from '@/services/api';
import BannerManager from '@/components/admin/BannerManager';
import { useAdminAuth, ADMIN_PATH } from '@/contexts/AuthContext';
import { useSiteContent } from '@/contexts/SiteContentContext';
import { formatPrice } from '@/utils/formatPrice';
import { resolveBadgeLabel } from '@/utils/productTrustBadges';
import Button from '@/components/ui/Button';
import ProductContentEditor from '@/components/admin/ProductContentEditor';
import ProductExtrasEditor from '@/components/admin/ProductExtrasEditor';
import CostHint from '@/components/admin/CostHint';
import ProductPreviewDrawer from '@/components/admin/ProductPreviewDrawer';
import { draftToProduct } from '@/utils/productDraft';
import { AdminTabs } from '@/components/admin/AdminUi';
import ReadyChecklist from '@/components/admin/ReadyChecklist';
import {
    fieldClass,
    FormLabel,
    FormSection,
    OptionalSection,
    SectionHeader,
    RuleInput,
} from '@/components/admin/AdminFormUi';
import { useSingleFlight } from '@/hooks/useSingleFlight';
import { useUnsavedChangesWarning } from '@/hooks/useUnsavedChangesWarning';

const TAG_OPTIONS = ['New', 'Sale', 'Limited', 'Best Seller', 'Combo Deal'];

// Keep labels in sync with BADGE_ICONS in src/utils/productTrustBadges.js
const BADGE_OPTIONS = [
    'FSSAI Certified',
    'Lab Tested',
    '100% Vegetarian',
    'Gluten-Free',
    'No Added Sugar',
    'GMP Certified',
    'Free Delivery',
    'Fast Returns',
];

function normalizeTag(value) {
    return value.trim().replace(/\s+/g, ' ');
}

function tagExists(tags, candidate) {
    const norm = normalizeTag(candidate).toLowerCase();
    return tags.some((t) => t.toLowerCase() === norm);
}

const DEFAULT_OPTIONAL = {
    tags: true,
    badges: true,
    features: false,
    ingredients: false,
    howToUse: false,
    nutrition: false,
    faqs: false,
    payment: true,
    variants: false,
};

const emptyProduct = {
    title: '',
    price: '',
    originalPrice: '',
    discount: 0,
    category: '',
    tags: [],
    badges: [],
    showTrustBadges: true,
    rating: 0,
    reviewCount: 0,
    description: '',
    features: [''],
    ingredients: [],
    howToUse: [],
    nutrition: { servingSize: '', rows: [] },
    faqs: [],
    concerns: [],
    series: '',
    // A new product starts with one empty reel and one empty ribbon line already open, so where to add them is plain; empty ones are not saved.
    videos: [{ url: '', poster: '', title: '' }],
    infoBanners: [],
    highlights: [{ icon: 'leaf', title: '', sub: '' }],
    clubEligible: true,
    clubPrice: '',
    stock: '',
    lowStockAlert: '',
    images: [],
    variants: [],
    isNew: false,
    isBestSeller: false,
    isTrendingPinned: false,
    isPublished: true,
    codEnabled: true,
    onlinePaymentEnabled: true,
};

let variantSeq = 0;
function makeVariant(patch = {}) {
    variantSeq += 1;
    return {
        key: `new-${Date.now()}-${variantSeq}`, // stable React key only; not sent to the server unless it's a real id
        id: null,
        label: '',
        netQuantity: '',
        image: '', // '' = reuse the product's own photos
        price: '',
        originalPrice: '',
        stock: '',
        sku: '',
        isDefault: false,
        units: 1,
        tag: '',
        clubPrice: '',
        ...patch,
    };
}

// Cycled through so a fresh row's placeholder isn't always the same example
// makes it obvious variants aren't only for "month supply" durations.
const VARIANT_LABEL_PLACEHOLDERS = ['e.g. Small', 'e.g. Large', 'e.g. 3 Month Supply', 'e.g. 250ml'];

export default function AdminProductFormPage() {
    const { id } = useParams();
    const isNew = !id || id === 'new';
    const [costs, setCosts] = useState({});
    const navigate = useNavigate();
    const { adminToken } = useAdminAuth();
    const { content: siteContent } = useSiteContent();
    const [form, setForm] = useState(emptyProduct);
    // What the form held when it opened (or was last saved), to know whether leaving would lose edits.
    const [baseline, setBaseline] = useState(() => JSON.stringify(emptyProduct));
    const [justSaved, setJustSaved] = useState(false);
    const dirty = !justSaved && JSON.stringify(form) !== baseline;
    useUnsavedChangesWarning(dirty);
    const [categories, setCategories] = useState([]);
    const [customTag, setCustomTag] = useState('');
    const [customBadge, setCustomBadge] = useState('');
    const [saving, setSaving] = useState(false);
    const [uploading, setUploading] = useState(false);
    const [error, setError] = useState('');
    const [optional, setOptional] = useState(DEFAULT_OPTIONAL);
    const [previewOpen, setPreviewOpen] = useState(false);
    const [section, setSection] = useState('basics');
    const errorRef = useRef(null);
    // Everything a product needs is on the first tab: show the message there, in view.
    useEffect(() => {
        if (!error) return undefined;
        setSection('basics');
        // After the tab has changed: scrolling at once aimed at the old layout and stopped short of the message.
        const frame = requestAnimationFrame(() => requestAnimationFrame(() => errorRef.current?.scrollIntoView({ block: 'center', behavior: 'instant' })));
        return () => cancelAnimationFrame(frame);
    }, [error]);

    const setOptionalSection = (key, value) => {
        setOptional((o) => ({ ...o, [key]: value }));
    };

    useEffect(() => {
        if (!adminToken) return;
        api.get('/api/categories/admin/all', adminToken).then(setCategories).catch(() => setCategories([]));
        // What each bottle (or pack size) costs the shop, from the purchases entered so far: shown under the price so it can be set with the cost in view.
        api.get('/api/purchases/admin/costs', adminToken).then((r) => setCosts(r?.costs ?? {})).catch(() => setCosts({}));
        if (!isNew && id) {
            api.get(`/api/products/admin/${id}`, adminToken).then((p) => {
                const loaded = {
                    title: p.title,
                    price: p.price,
                    originalPrice: p.originalPrice,
                    discount: p.discount,
                    category: p.category,
                    tags: p.tags,
                    badges: p.badges ?? [],
                    showTrustBadges: p.showTrustBadges !== false,
                    rating: p.rating,
                    reviewCount: p.reviewCount,
                    description: p.description,
                    features: p.features.length ? p.features : [''],
                    ingredients: p.ingredients ?? [],
                    howToUse: p.howToUse ?? [],
                    nutrition: p.nutrition ?? { servingSize: '', rows: [] },
                    faqs: p.faqs ?? [],
                    concerns: p.concerns ?? [],
                    series: p.series ?? '',
                    videos: p.videos ?? [],
                    infoBanners: p.infoBanners ?? [],
                    highlights: p.highlights ?? [],
                    clubEligible: p.clubEligible !== false,
                    clubPrice: p.clubPrice ?? '',
                    stock: p.stock,
                    lowStockAlert: p.lowStockAlert ?? '',
                    images: p.images,
                    variants: (p.variants ?? []).map((v) => makeVariant({
                        id: v.id,
                        label: v.label,
                        netQuantity: v.netQuantity ?? '',
                        image: v.image ?? '',
                        price: v.price,
                        originalPrice: v.originalPrice,
                        stock: v.stock,
                        sku: v.sku ?? '',
                        isDefault: v.isDefault,
                        units: v.units ?? 1,
                        tag: v.tag ?? '',
                        clubPrice: v.clubPrice ?? '',
                    })),
                    isNew: p.isNew,
                    isBestSeller: p.isBestSeller,
                    isTrendingPinned: p.isTrendingPinned,
                    isPublished: p.isPublished,
                    codEnabled: p.codEnabled !== false,
                    onlinePaymentEnabled: p.onlinePaymentEnabled !== false,
                };
                setForm(loaded);
                setBaseline(JSON.stringify(loaded));
                setOptional({
                    tags: (p.tags?.length > 0) || p.isNew || p.isBestSeller || p.isTrendingPinned,
                    badges: p.showTrustBadges !== false,
                    features: p.features?.some((f) => f.trim()),
                    ingredients: (p.ingredients?.length ?? 0) > 0,
                    howToUse: (p.howToUse?.length ?? 0) > 0,
                    nutrition: (p.nutrition?.rows?.length ?? 0) > 0,
                    faqs: (p.faqs?.length ?? 0) > 0,
                    payment: p.codEnabled === false || p.onlinePaymentEnabled === false,
                    variants: (p.variants?.length ?? 0) > 0,
                });
            });
        }
    }, [adminToken, id, isNew]);

    const update = (key, value) => {
        setForm((prev) => ({ ...prev, [key]: value }));
    };

    // Once pack-size variants are on, the base Price/Original Price/Stock
    // fields are hidden and derived from the default variant instead, the
    // rest of the app (product cards, search, cart) still just reads the
    // product's own price/stock fields, so this is what keeps them accurate.
    const defaultVariant = optional.variants
        ? (form.variants.find((v) => v.isDefault) || form.variants[0])
        : null;

    const price = Number(defaultVariant ? defaultVariant.price : form.price);
    const originalPrice = Number(defaultVariant ? (defaultVariant.originalPrice || defaultVariant.price) : form.originalPrice);
    const stock = defaultVariant
        ? form.variants.reduce((sum, v) => sum + (Number(v.stock) || 0), 0)
        : Number(form.stock);

    const computedDiscount = useMemo(() => {
        if (!Number.isFinite(price) || !Number.isFinite(originalPrice) || originalPrice <= price) return 0;
        return Math.round(((originalPrice - price) / originalPrice) * 100);
    }, [price, originalPrice]);

    // What the shop page would look like if this form were saved right now (only built while the preview is open).
    const previewDraft = useMemo(
        () => (previewOpen ? draftToProduct(form, { variantsOn: optional.variants }) : { product: null, missing: [] }),
        [previewOpen, form, optional.variants],
    );

    const priced = optional.variants
        ? form.variants.length >= 2 && form.variants.every((v) => v.label.trim() && Number(v.price) > 0)
        : Number(form.price) > 0 && Number(form.originalPrice) > 0;
    const stocked = optional.variants
        ? form.variants.length > 0 && form.variants.every((v) => String(v.stock).trim() !== '')
        : String(form.stock).trim() !== '';
    const checklist = [
        { label: 'Name', done: Boolean(String(form.title).trim()) },
        { label: 'Description', done: Boolean(String(form.description).trim()) },
        { label: 'Category', done: Boolean(form.category) },
        { label: 'Photo', done: form.images?.length > 0 },
        { label: 'Price', done: priced },
        { label: 'Stock', done: stocked },
    ];

    const handleImageUpload = async (e) => {
        if (!adminToken || !e.target.files?.length) return;
        setUploading(true);
        setError('');
        try {
            const urls = await api.upload(Array.from(e.target.files), adminToken);
            setForm((prev) => ({ ...prev, images: [...prev.images, ...urls] }));
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Upload failed');
        } finally {
            setUploading(false);
            e.target.value = '';
        }
    };

    // A variant's cover photo doesn't have to already be one of the
    // product's own gallery images, this uploads a brand-new photo
    // dedicated to just this one option (e.g. a different color/flavor
    // never shown elsewhere on the product).
    const [uploadingVariantPhoto, setUploadingVariantPhoto] = useState(null);
    const handleVariantPhotoUpload = async (index, e) => {
        if (!adminToken || !e.target.files?.length) return;
        setUploadingVariantPhoto(index);
        setError('');
        try {
            const urls = await api.upload(Array.from(e.target.files).slice(0, 1), adminToken);
            if (urls[0]) updateVariant(index, { image: urls[0] });
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Upload failed');
        } finally {
            setUploadingVariantPhoto(null);
            e.target.value = '';
        }
    };

    const toggleTag = (tag) => {
        const normalized = normalizeTag(tag);
        if (!normalized) return;
        setForm((prev) => ({
            ...prev,
            tags: tagExists(prev.tags, normalized)
                ? prev.tags.filter((t) => t.toLowerCase() !== normalized.toLowerCase())
                : [...prev.tags, normalized],
        }));
    };

    const addCustomTag = () => {
        const normalized = normalizeTag(customTag);
        if (!normalized) return;
        setForm((prev) => {
            if (tagExists(prev.tags, normalized)) return prev;
            return { ...prev, tags: [...prev.tags, normalized] };
        });
        setCustomTag('');
        setOptional((o) => ({ ...o, tags: true }));
    };

    const removeTag = (tag) => {
        setForm((prev) => ({
            ...prev,
            tags: prev.tags.filter((t) => t !== tag),
        }));
    };

    const customTagsOnly = useMemo(
        () => form.tags.filter((t) => !TAG_OPTIONS.some((opt) => opt.toLowerCase() === t.toLowerCase())),
        [form.tags],
    );

    const toggleBadge = (badge) => {
        const normalized = normalizeTag(badge);
        if (!normalized) return;
        setForm((prev) => ({
            ...prev,
            badges: tagExists(prev.badges, normalized)
                ? prev.badges.filter((b) => b.toLowerCase() !== normalized.toLowerCase())
                : [...prev.badges, normalized],
        }));
    };

    const addCustomBadge = () => {
        const normalized = normalizeTag(customBadge);
        if (!normalized) return;
        setForm((prev) => {
            if (tagExists(prev.badges, normalized)) return prev;
            return { ...prev, badges: [...prev.badges, normalized] };
        });
        setCustomBadge('');
    };

    const removeBadge = (badge) => {
        setForm((prev) => ({
            ...prev,
            badges: prev.badges.filter((b) => b !== badge),
        }));
    };

    const customBadgesOnly = useMemo(
        () => form.badges.filter((b) => !BADGE_OPTIONS.some((opt) => opt.toLowerCase() === b.toLowerCase())),
        [form.badges],
    );

    const toggleBadgesSection = (v) => {
        setOptionalSection('badges', v);
        setForm((prev) => ({ ...prev, showTrustBadges: v, badges: v ? prev.badges : [] }));
    };

    // ---- Variants: one product, multiple buyable options, different
    // sizes (Small/Medium/Large, 100ml/250ml/500ml), pack counts, or
    // durations (1/3/6 Month Supply). All options share the same photos,
    // description, and category as the product above, only label,
    // quantity label, price, and stock differ per option. ----------------

    const toggleVariantsSection = (v) => {
        setOptionalSection('variants', v);
        if (v && form.variants.length === 0) {
            setForm((prev) => ({ ...prev, variants: [makeVariant({ isDefault: true }), makeVariant({})] }));
        } else if (!v) {
            setForm((prev) => ({ ...prev, variants: [] }));
        }
    };

    const addVariant = () => {
        setForm((prev) => ({
            ...prev,
            variants: [...prev.variants, makeVariant({ isDefault: prev.variants.length === 0 })],
        }));
    };

    const updateVariant = (index, patch) => {
        setForm((prev) => ({
            ...prev,
            variants: prev.variants.map((v, i) => (i === index ? { ...v, ...patch } : v)),
        }));
    };

    const removeVariant = (index) => {
        setForm((prev) => {
            const next = prev.variants.filter((_, i) => i !== index);
            // Keep exactly one default so the storefront always has a
            // pre-selected option, promote the first remaining variant if
            // the one just removed was it.
            if (next.length > 0 && !next.some((v) => v.isDefault)) {
                next[0] = { ...next[0], isDefault: true };
            }
            return { ...prev, variants: next };
        });
    };

    const setDefaultVariant = (index) => {
        setForm((prev) => ({
            ...prev,
            variants: prev.variants.map((v, i) => ({ ...v, isDefault: i === index })),
        }));
    };

    const handleSubmit = useSingleFlight(async (e) => {
        e.preventDefault();
        if (!adminToken) return;

        setError('');

        if (!form.images?.length) {
            setError('Please upload at least one product image.');
            return;
        }
        if (!form.category) {
            setError('Please select a category.');
            return;
        }
        if (!form.title.trim()) {
            setError('Please enter a product title.');
            return;
        }
        if (!form.description.trim()) {
            setError('Please enter a product description.');
            return;
        }
        if (!Number.isFinite(price) || price <= 0) {
            setError('Please enter a valid price greater than 0.');
            return;
        }
        if (!Number.isFinite(originalPrice) || originalPrice <= 0) {
            setError('Please enter the MRP (a number greater than 0).');
            return;
        }
        if (!optional.variants && price > originalPrice) {
            setError('The selling price cannot be higher than the MRP. Lower the price or raise the MRP.');
            return;
        }
        if (!Number.isFinite(stock) || stock < 0) {
            setError('Please enter a valid stock quantity (0 or more).');
            return;
        }
        if (optional.variants) {
            if (form.variants.length < 2) {
                setError('Add at least 2 options (e.g. "Small" / "Large", or "100ml" / "250ml"). If this product comes in only one size, switch sizes off.');
                return;
            }
            for (const v of form.variants) {
                if (!v.label.trim()) {
                    setError('Every option needs a label (e.g. "Large", "250ml", or "3 Month Supply").');
                    return;
                }
                if (!Number.isFinite(Number(v.price)) || Number(v.price) <= 0) {
                    setError(`Enter a valid price for "${v.label}".`);
                    return;
                }
                if (Number(v.originalPrice) > 0 && Number(v.price) > Number(v.originalPrice)) {
                    setError(`The price of "${v.label}" cannot be higher than its MRP.`);
                    return;
                }
                if (!Number.isFinite(Number(v.stock)) || Number(v.stock) < 0) {
                    setError(`Enter a valid stock quantity for "${v.label}".`);
                    return;
                }
            }
        }

        setSaving(true);

        try {
            const cleanVariants = optional.variants
                ? form.variants.map((v) => ({
                    id: v.id || undefined,
                    label: v.label.trim(),
                    netQuantity: v.netQuantity.trim() || null,
                    image: v.image || null,
                    price: Number(v.price),
                    originalPrice: Number(v.originalPrice) || Number(v.price),
                    stock: Number(v.stock) || 0,
                    sku: v.sku.trim() || null,
                    isDefault: v.isDefault,
                    units: Math.max(1, Number(v.units) || 1),
                    tag: String(v.tag ?? '').trim(),
                    clubPrice: Number(v.clubPrice) > 0 ? Number(v.clubPrice) : null,
                }))
                : [];

            const payload = {
                ...form,
                title: form.title.trim(),
                description: form.description.trim(),
                price,
                originalPrice,
                stock,
                // A section switched off is saved as off: its content is cleared, so the storefront stops showing it and the
                // section does not switch itself back on when the product is opened again.
                tags: optional.tags ? form.tags.map((t) => normalizeTag(t)).filter(Boolean) : [],
                isNew: optional.tags ? form.isNew : false,
                isBestSeller: optional.tags ? form.isBestSeller : false,
                isTrendingPinned: optional.tags ? form.isTrendingPinned : false,
                badges: form.badges.map((b) => normalizeTag(b)).filter(Boolean),
                features: optional.features ? form.features.filter((f) => f.trim()) : [],
                ingredients: optional.ingredients ? form.ingredients.filter((i) => i.name.trim()) : [],
                howToUse: optional.howToUse ? form.howToUse.filter((s) => s.trim()) : [],
                nutrition: optional.nutrition
                    ? { servingSize: form.nutrition.servingSize.trim(), rows: form.nutrition.rows.filter((r) => r.name.trim() && r.value.trim()) }
                    : { servingSize: '', rows: [] },
                faqs: optional.faqs ? form.faqs.filter((f) => f.question.trim() && f.answer.trim()) : [],
                // Payment section off = no product-specific restriction: both ways to pay follow the store settings.
                codEnabled: optional.payment ? form.codEnabled : true,
                onlinePaymentEnabled: optional.payment ? form.onlinePaymentEnabled : true,
                concerns: form.concerns,
                series: form.series ?? '',
                videos: form.videos.filter((v) => v.url),
                infoBanners: form.infoBanners.filter((b) => b.image),
                highlights: form.highlights.filter((h) => h.title.trim()).map((h) => ({ icon: h.icon, title: h.title.trim(), sub: (h.sub ?? '').trim() })),
                clubEligible: form.clubEligible,
                clubPrice: Number(form.clubPrice) > 0 ? Number(form.clubPrice) : null,
                // Empty = the shop's usual alert level (5).
                lowStockAlert: String(form.lowStockAlert).trim() === '' ? null : Number(form.lowStockAlert),
                discount: computedDiscount,
                variants: cleanVariants,
                // Deliberately NOT sending enable3dPreview: this form has no UI for it, and sending
                // enable3DPreview:false on every save used to silently wipe any product's 3D-preview flag.
                // Omitting the key lets the backend leave it untouched.
            };

            if (isNew) {
                await api.post('/api/products', payload, adminToken);
            } else {
                await api.put(`/api/products/${id}`, payload, adminToken);
            }

            setJustSaved(true);
            navigate(`${ADMIN_PATH}/products`);
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Save failed');
        } finally {
            setSaving(false);
        }
    });

    return (
        <div className="max-w-5xl mx-auto">
            <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4 mb-6">
                <div>
                    <h1 className="font-display text-3xl text-ink mb-1 max-lg:hidden">
                        {isNew ? 'Add Product' : 'Edit Product'}
                    </h1>
                    <p className="text-admin-muted text-sm max-w-xl">
                        {isNew
                            ? 'Create a catalog item with photos and pricing. Only basics, pricing, and images are required.'
                            : 'Update product details, images, and store settings.'}
                    </p>
                </div>
                <div className="flex flex-wrap gap-2">
                    <Button type="button" variant="outline" size="sm" className="normal-case tracking-normal" onClick={() => setPreviewOpen(true)}>
                        <Eye size={15} aria-hidden="true" /> Preview page
                    </Button>
                    <Button to={`${ADMIN_PATH}/products`} variant="outline" size="sm" className="normal-case tracking-normal">
                        Back to products
                    </Button>
                </div>
            </div>

            <AdminTabs
                label="Parts of the product"
                value={section}
                onChange={setSection}
                tabs={[
                    { value: 'basics', label: '1. Basics & photos' },
                    { value: 'page', label: '2. Reels, ribbon & page' },
                    { value: 'selling', label: '3. Labels & payment' },
                ]}
            />

            {/* noValidate: the checks below name the problem in words, and a required box on another tab cannot block the button silently. */}
            <form onSubmit={handleSubmit} noValidate className="space-y-4">
                {error && (
                    <div ref={errorRef} role="alert" className="scroll-mt-24 p-4 rounded-xl bg-danger-tint border border-danger/30 text-danger text-sm flex gap-3">
                        <AlertCircle size={18} className="flex-shrink-0" />
                        <span>{error}</span>
                    </div>
                )}

                <div hidden={section !== 'basics'} className="space-y-4">
                <div className="rounded-xl border border-primary/20 bg-primary-tint/50 p-4 text-sm">
                    <p className="font-semibold text-ink">Where things are on this form</p>
                    <ul className="mt-2 grid gap-1.5 text-admin-muted sm:grid-cols-2">
                        <li><strong className="text-ink">Photos:</strong> on this tab, in the Photos box below. Upload as many as you like; the first is the cover.</li>
                        <li><strong className="text-ink">Price, stock and the low stock alert:</strong> on this tab, in Pricing &amp; stock.</li>
                        <li><strong className="text-ink">Reels (videos):</strong> tab 2. Upload a video file, or paste a YouTube or Instagram link.</li>
                        <li><strong className="text-ink">Running ribbon:</strong> tab 2. The lines that glide under the price on the product page.</li>
                    </ul>
                    <button type="button" onClick={() => setSection('page')} className="mt-3 inline-flex min-h-10 items-center rounded-full border border-primary px-4 text-sm font-semibold text-primary hover:bg-primary-tint">Go to reels and running ribbon</button>
                </div>
                <ReadyChecklist items={checklist} />
                <FormSection>
                    <SectionHeader
                        icon={Package}
                        title="Product info"
                        description="Title, description, and category"
                    />
                    <div className="space-y-3">
                        <div>
                            <FormLabel required>Title</FormLabel>
                            <input
                                value={form.title}
                                onChange={(e) => update('title', e.target.value)}
                                className={fieldClass}
                                placeholder="e.g. Plant Protein Isolate"
                                required
                            />
                        </div>
                        <div>
                            <FormLabel required>Description</FormLabel>
                            <textarea
                                value={form.description}
                                onChange={(e) => update('description', e.target.value)}
                                rows={4}
                                required
                                className={`${fieldClass} resize-none rounded-xl`}
                                placeholder="What it is, who it is for, key ingredients and how it helps…"
                            />
                        </div>
                        <div>
                            <FormLabel required>Category</FormLabel>
                            <select
                                aria-label="Category"
                                value={form.category}
                                onChange={(e) => update('category', e.target.value)}
                                required
                                className={fieldClass}
                            >
                                <option value="">Select category</option>
                                {categories.map((c) => (
                                    <option key={c.id} value={c.slug}>{c.label}</option>
                                ))}
                            </select>
                        </div>
                    </div>
                </FormSection>

                <FormSection>
                    <SectionHeader
                        icon={ImageIcon}
                        title="Photos"
                        description="At least one photo. The first (Cover) is the one shown on product cards and in the homepage showcase. Best: a portrait photo (4:5, about 1200 x 1500 px) on a plain background."
                        action={(
                            <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-sm font-medium text-primary bg-primary/5 hover:bg-primary/10 border border-primary/20 cursor-pointer">
                                <Upload size={14} />
                                {uploading ? 'Uploading…' : 'Upload'}
                                <input type="file" multiple accept="image/*" className="hidden" onChange={handleImageUpload} />
                            </label>
                        )}
                    />
                    {form.images.length === 0 ? (
                        <label className="flex flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-admin-border bg-admin-surface-alt py-12 cursor-pointer hover:border-primary/30 hover:bg-primary/5 transition-colors">
                            <ImageIcon size={32} className="text-admin-muted/40" />
                            <span className="text-sm text-admin-muted">Click to upload product images</span>
                            <span className="text-xs text-admin-muted">JPG, PNG, WebP · max 5MB each</span>
                            <input type="file" multiple accept="image/*" className="hidden" onChange={handleImageUpload} />
                        </label>
                    ) : (
                        <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 gap-3">
                            {form.images.map((img, i) => {
                                // Photos are shown in this order on the product page; the first one is the cover.
                                const move = (to) => setForm((prev) => {
                                    const next = [...prev.images];
                                    const [picked] = next.splice(i, 1);
                                    next.splice(to, 0, picked);
                                    return { ...prev, images: next };
                                });
                                // Controls are always visible on touch screens; on desktop they appear on hover and on keyboard focus.
                                const reveal = 'opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100 transition-opacity';
                                const small = "relative grid size-7 place-items-center rounded-lg bg-ink/70 text-white before:absolute before:-inset-1.5 before:content-[''] hover:bg-ink disabled:opacity-40";
                                return (
                                    <div key={`${img}-${i}`} className="relative group aspect-square rounded-xl overflow-hidden border border-admin-border bg-admin-surface-alt">
                                        <img src={imageUrl(img)} alt={`Photo ${i + 1}`} className="w-full h-full object-cover" />
                                        <button
                                            type="button"
                                            onClick={() => setForm((prev) => ({
                                                ...prev,
                                                images: prev.images.filter((_, j) => j !== i),
                                            }))}
                                            className={`absolute top-1.5 right-1.5 grid size-7 place-items-center rounded-lg bg-danger text-white shadow-sm before:absolute before:-inset-1.5 before:content-[''] ${reveal}`}
                                            aria-label={`Remove photo ${i + 1}`}
                                        >
                                            <X size={14} />
                                        </button>
                                        <div className={`absolute inset-x-1.5 bottom-1.5 flex items-center gap-1.5 ${i === 0 ? '' : reveal}`}>
                                            {i === 0 ? (
                                                <span className="text-[9px] font-semibold uppercase tracking-wider px-1.5 py-0.5 rounded bg-ink/70 text-white">Cover</span>
                                            ) : (
                                                <button type="button" onClick={() => move(0)} className="text-[9px] font-semibold uppercase tracking-wider px-1.5 py-1 rounded bg-ink/60 text-white hover:bg-ink">
                                                    Set as cover
                                                </button>
                                            )}
                                            {form.images.length > 1 && (
                                                <span className={`ml-auto flex gap-1.5 ${i === 0 ? reveal : ''}`}>
                                                    <button type="button" onClick={() => move(i - 1)} disabled={i === 0} className={small} aria-label={`Move photo ${i + 1} earlier`}><ChevronLeft size={14} /></button>
                                                    <button type="button" onClick={() => move(i + 1)} disabled={i === form.images.length - 1} className={small} aria-label={`Move photo ${i + 1} later`}><ChevronRight size={14} /></button>
                                                </span>
                                            )}
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    )}
                </FormSection>

                <FormSection>
                    <SectionHeader
                        icon={Tag}
                        title="Pricing & stock"
                        description={optional.variants
                            ? 'Managed per option below, because this product has more than one size'
                            : 'Sale price, MRP, and inventory'}
                    />
                    {!optional.variants && (
                        <div className="grid sm:grid-cols-3 gap-3">
                            <div>
                                <FormLabel required>Price (₹)</FormLabel>
                                <RuleInput
                                    kind="integer"
                                    type="number"
                                    min="1"
                                    value={form.price}
                                    onChange={(e) => update('price', e.target.value)}
                                    className={fieldClass}
                                    placeholder="e.g. 2499"
                                    required
                                />
                            </div>
                            <div>
                                <FormLabel required>MRP (₹, shown crossed out)</FormLabel>
                                <RuleInput
                                    kind="integer"
                                    type="number"
                                    min="1"
                                    value={form.originalPrice}
                                    onChange={(e) => update('originalPrice', e.target.value)}
                                    className={fieldClass}
                                    placeholder="e.g. 3499"
                                    required
                                />
                            </div>
                            <div>
                                <FormLabel required>Stock</FormLabel>
                                <RuleInput
                                    kind="integer"
                                    type="number"
                                    min="0"
                                    value={form.stock}
                                    onChange={(e) => update('stock', e.target.value)}
                                    className={fieldClass}
                                    placeholder="e.g. 10"
                                    required
                                />
                            </div>
                        </div>
                    )}
                    {!optional.variants && <CostHint cost={isNew ? undefined : costs[`${id}|`]} price={Number(form.price)} saved={!isNew} />}
                    <div className="max-w-xs">
                        <FormLabel>Low stock alert</FormLabel>
                        <RuleInput kind="integer" type="number" min="0" value={form.lowStockAlert} onChange={(e) => update('lowStockAlert', e.target.value)} className={fieldClass} placeholder="5" />
                        <p className="mt-1.5 text-xs text-admin-muted">Warn me when this product is down to this many (or fewer){optional.variants ? ' in any size' : ''}. Leave empty for the usual 5. Each product has its own.</p>
                    </div>
                    {Number.isFinite(price) && price > 0 && Number.isFinite(originalPrice) && originalPrice > 0 && (
                        <div className="rounded-xl border border-admin-border bg-admin-surface-alt p-3 flex flex-wrap items-center justify-between gap-2 text-sm">
                            <span className="text-admin-muted">
                                {optional.variants ? `Customer sees (default: "${defaultVariant?.label || 'not chosen'}")` : 'Customer sees'}
                            </span>
                            <div className="flex items-center gap-3">
                                <span className="font-semibold text-ink">{formatPrice(price)}</span>
                                {originalPrice > price && (
                                    <>
                                        <span className="text-admin-muted line-through">{formatPrice(originalPrice)}</span>
                                        <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-primary/10 text-primary border border-primary/20">
                                            {computedDiscount}% off
                                        </span>
                                    </>
                                )}
                            </div>
                        </div>
                    )}

                    <OptionalSection
                        icon={Boxes}
                        title="Sold in more than one size?"
                        description="Switch on to give each size or pack (250 ml, 500 ml, 3-month supply) its own price and stock. Photos and description are shared."
                        enabled={optional.variants}
                        onToggle={toggleVariantsSection}
                    >
                        <div className="space-y-3">
                            {form.variants.map((v, i) => (
                                <div key={v.key} className="rounded-xl border border-admin-border bg-admin-surface-alt p-3 sm:p-4 space-y-3">
                                    <div className="flex items-start justify-between gap-3">
                                        <button
                                            type="button"
                                            onClick={() => setDefaultVariant(i)}
                                            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold border transition-colors ${
                                                v.isDefault
                                                    ? 'bg-primary text-canvas border-primary'
                                                    : 'border-admin-border text-admin-muted hover:border-primary/40 bg-white'
                                            }`}
                                            title="Pre-selected option on the product page"
                                        >
                                            <Star size={11} fill={v.isDefault ? 'currentColor' : 'none'} />
                                            {v.isDefault ? 'Shown first' : 'Show this first'}
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => removeVariant(i)}
                                            className="p-1.5 rounded-lg text-danger hover:bg-danger-tint shrink-0"
                                            aria-label="Remove option"
                                        >
                                            <Trash2 size={15} />
                                        </button>
                                    </div>

                                    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                                        <div className="col-span-2 lg:col-span-1">
                                            <FormLabel required>Size name</FormLabel>
                                            <input
                                                value={v.label}
                                                onChange={(e) => updateVariant(i, { label: e.target.value })}
                                                className={fieldClass}
                                                placeholder={VARIANT_LABEL_PLACEHOLDERS[i % VARIANT_LABEL_PLACEHOLDERS.length]}
                                                required
                                            />
                                        </div>
                                        <div>
                                            <FormLabel required>Price (₹)</FormLabel>
                                            <RuleInput
                                                kind="integer"
                                                type="number"
                                                min="1"
                                                value={v.price}
                                                onChange={(e) => updateVariant(i, { price: e.target.value })}
                                                className={fieldClass}
                                                placeholder="e.g. 1799"
                                                required
                                            />
                                        </div>
                                        <div>
                                            <FormLabel>MRP (₹)</FormLabel>
                                            <RuleInput
                                                kind="integer"
                                                type="number"
                                                min="1"
                                                value={v.originalPrice}
                                                onChange={(e) => updateVariant(i, { originalPrice: e.target.value })}
                                                className={fieldClass}
                                                placeholder="e.g. 2697"
                                            />
                                        </div>
                                        <div>
                                            <FormLabel required>Stock</FormLabel>
                                            <RuleInput
                                                kind="integer"
                                                type="number"
                                                min="0"
                                                value={v.stock}
                                                onChange={(e) => updateVariant(i, { stock: e.target.value })}
                                                className={fieldClass}
                                                placeholder="e.g. 40"
                                                required
                                            />
                                        </div>
                                    </div>
                                    <CostHint cost={!isNew && v.id ? costs[`${id}|${v.id}`] : undefined} price={Number(v.price)} saved={!isNew && Boolean(v.id)} label={v.label?.trim() || 'this size'} />
                                    <details className="group rounded-lg border border-admin-border-light bg-white">
                                        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 px-3 text-sm font-medium text-primary">
                                            <span>More options<span className="ml-1.5 font-normal text-admin-muted">{[v.netQuantity, v.tag, Number(v.clubPrice) > 0 ? `Club ₹${v.clubPrice}` : '', v.image ? 'own photo' : ''].filter(Boolean).join(' · ') || 'size text, ribbon, club price, photo'}</span></span>
                                            <ChevronDown size={16} className="shrink-0 transition-transform group-open:rotate-180" aria-hidden="true" />
                                        </summary>
                                        <div className="space-y-3 border-t border-admin-border-light p-3">
                                    <div>
                                            <FormLabel>Size / quantity label</FormLabel>
                                            <input
                                                value={v.netQuantity}
                                                onChange={(e) => updateVariant(i, { netQuantity: e.target.value })}
                                                className={fieldClass}
                                                placeholder="e.g. 250ml, 60 capsules, 180g"
                                            />
                                    </div>
                                    <div className="grid gap-3 sm:grid-cols-3">
                                        <div>
                                            <FormLabel>Bottles / packs in this option</FormLabel>
                                            <RuleInput kind="integer" type="number" min="1" max="12" value={v.units} onChange={(e) => updateVariant(i, { units: e.target.value })} className={fieldClass} />
                                            <p className="mt-1 text-xs text-admin-muted">Shown as that many bottles on the card.</p>
                                        </div>
                                        <div>
                                            <FormLabel>Ribbon (optional)</FormLabel>
                                            <input value={v.tag} maxLength={40} onChange={(e) => updateVariant(i, { tag: e.target.value })} className={fieldClass} placeholder="e.g. Super saver" />
                                        </div>
                                        <div>
                                            <FormLabel>Club price (₹, optional)</FormLabel>
                                            <RuleInput kind="integer" type="number" min="0" value={v.clubPrice} onChange={(e) => updateVariant(i, { clubPrice: e.target.value })} className={fieldClass} placeholder="Automatic" />
                                        </div>
                                    </div>

                                    {form.images.length > 0 && (
                                        <div>
                                            <FormLabel>Cover photo for this option</FormLabel>
                                            <div className="flex flex-wrap gap-2">
                                                <button
                                                    type="button"
                                                    onClick={() => updateVariant(i, { image: '' })}
                                                    className={`px-3 py-2 rounded-lg border text-xs transition-colors ${
                                                        !v.image ? 'border-primary bg-primary/5 text-primary' : 'border-admin-border text-admin-muted hover:border-primary/30'
                                                    }`}
                                                >
                                                    Same as product
                                                </button>
                                                {form.images.map((img) => (
                                                    <button
                                                        key={img}
                                                        type="button"
                                                        onClick={() => updateVariant(i, { image: img })}
                                                        className={`w-11 h-11 rounded-lg overflow-hidden border-2 transition-colors shrink-0 ${
                                                            v.image === img ? 'border-primary' : 'border-transparent opacity-70 hover:opacity-100'
                                                        }`}
                                                        title="Use this photo for this option"
                                                    >
                                                        <img src={imageUrl(img)} alt="" className="w-full h-full object-cover" />
                                                    </button>
                                                ))}
                                                {v.image && !form.images.includes(v.image) && (
                                                    <button
                                                        type="button"
                                                        className="w-11 h-11 rounded-lg overflow-hidden border-2 border-primary shrink-0"
                                                        title="This option's own uploaded photo"
                                                    >
                                                        <img src={imageUrl(v.image)} alt="" className="w-full h-full object-cover" />
                                                    </button>
                                                )}
                                                <label
                                                    className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-dashed text-xs cursor-pointer transition-colors ${
                                                        uploadingVariantPhoto === i
                                                            ? 'border-admin-border text-admin-muted pointer-events-none'
                                                            : 'border-primary/40 text-primary hover:bg-primary/5'
                                                    }`}
                                                >
                                                    <Upload size={12} />
                                                    {uploadingVariantPhoto === i ? 'Uploading…' : 'Upload new'}
                                                    <input
                                                        type="file"
                                                        accept="image/*"
                                                        className="hidden"
                                                        onChange={(e) => handleVariantPhotoUpload(i, e)}
                                                        disabled={uploadingVariantPhoto === i}
                                                    />
                                                </label>
                                            </div>
                                            <p className="text-[11px] text-admin-muted mt-1.5">
                                                Pick one of the photos above, or upload a photo just for this option (e.g. a different color). It won't be added to the main gallery.
                                            </p>
                                        </div>
                                    )}

                                        </div>
                                    </details>
                                </div>
                            ))}
                        </div>
                        <button
                            type="button"
                            onClick={addVariant}
                            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-sm font-medium text-primary bg-primary/5 hover:bg-primary/10 border border-primary/20"
                        >
                            <Plus size={14} /> Add option
                        </button>
                    </OptionalSection>
                </FormSection>

                <FormSection>
                    <SectionHeader icon={Eye} title="Show on the store" description="You can also switch this from the product list." />
                    <div>
                        <FormLabel>Visibility</FormLabel>
                        <div className="grid sm:grid-cols-2 gap-3">
                            <button
                                type="button"
                                onClick={() => update('isPublished', true)}
                                className={`rounded-xl border p-3 text-left transition-all ${
                                    form.isPublished
                                        ? 'border-primary bg-primary/5 ring-2 ring-primary/20'
                                        : 'border-admin-border bg-admin-surface-alt hover:border-line'
                                }`}
                            >
                                <p className="text-sm font-semibold text-ink">Published</p>
                                <p className="text-[11px] text-admin-muted mt-0.5">Visible on the storefront</p>
                            </button>
                            <button
                                type="button"
                                onClick={() => update('isPublished', false)}
                                className={`rounded-xl border p-3 text-left transition-all ${
                                    !form.isPublished
                                        ? 'border-primary bg-primary/5 ring-2 ring-primary/20'
                                        : 'border-admin-border bg-admin-surface-alt hover:border-line'
                                }`}
                            >
                                <p className="text-sm font-semibold text-ink">Hidden</p>
                                <p className="text-[11px] text-admin-muted mt-0.5">Draft: not shown to customers</p>
                            </button>
                        </div>
                    </div>

                </FormSection>

                </div>

                <div hidden={section !== 'page'} className="space-y-4">
                <FormSection>
                    <SectionHeader
                        icon={ListChecks}
                        title="What the product page says"
                        description="All optional. Each block appears on the product page only when you switch it on and fill it."
                    />
                    <OptionalSection
                        icon={ListChecks}
                        title="Product features"
                        description="Bullet points shown on the product page"
                        enabled={optional.features}
                        onToggle={(v) => setOptionalSection('features', v)}
                    >
                        <div className="space-y-2">
                            {form.features.map((feat, i) => (
                                <div key={i} className="flex gap-2">
                                    <input
                                        value={feat}
                                        onChange={(e) => {
                                            const next = [...form.features];
                                            next[i] = e.target.value;
                                            update('features', next);
                                        }}
                                        className={fieldClass}
                                        placeholder={`Feature ${i + 1}`}
                                    />
                                    <button
                                        type="button"
                                        onClick={() => update('features', form.features.filter((_, j) => j !== i))}
                                        className="p-2.5 rounded-lg text-danger hover:bg-danger-tint shrink-0"
                                        aria-label="Remove feature"
                                    >
                                        <Trash2 size={15} />
                                    </button>
                                </div>
                            ))}
                        </div>
                        <button
                            type="button"
                            onClick={() => update('features', [...form.features, ''])}
                            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-sm font-medium text-primary bg-primary/5 hover:bg-primary/10 border border-primary/20"
                        >
                            <Plus size={14} /> Add feature
                        </button>
                    </OptionalSection>

                    <ProductContentEditor form={form} update={update} optional={optional} setOptional={setOptionalSection} adminToken={adminToken} />

                    <ProductExtrasEditor form={form} update={update} siteContent={siteContent} adminToken={adminToken} basePrice={price} />

                </FormSection>

                <FormSection>
                    <SectionHeader
                        icon={ImageIcon}
                        title="Product page banners"
                        description="Promo images shown only on this product's own page, separate from the homepage banners"
                    />
                    {isNew ? (
                        <p className="text-sm text-admin-muted bg-admin-surface-alt border border-admin-border-light rounded-xl p-4">
                            Save this product first. Then you can add banners to its page.
                        </p>
                    ) : (
                        <BannerManager productId={id} />
                    )}
                </FormSection>

                </div>

                <div hidden={section !== 'selling'} className="space-y-4">
                <FormSection>
                    <SectionHeader
                        icon={Layers}
                        title="Labels, badges & payment"
                        description="All optional. Switch on only what this product needs."
                    />

                    <OptionalSection
                        icon={Sparkles}
                        title="Tags & badges"
                        description="Sale tags, new arrival, and best seller"
                        enabled={optional.tags}
                        onToggle={(v) => setOptionalSection('tags', v)}
                    >
                        <div className="flex flex-wrap gap-2">
                            {TAG_OPTIONS.map((tag) => (
                                <button
                                    key={tag}
                                    type="button"
                                    onClick={() => toggleTag(tag)}
                                    className={`px-3 py-1.5 rounded-full text-xs border transition-colors ${
                                        tagExists(form.tags, tag)
                                            ? 'bg-primary text-canvas border-primary'
                                            : 'border-admin-border text-admin-muted hover:border-primary/40 bg-white'
                                    }`}
                                >
                                    {tag}
                                </button>
                            ))}
                        </div>

                        {customTagsOnly.length > 0 && (
                            <div>
                                <p className="text-[10px] uppercase tracking-wider text-admin-muted mb-2">Custom tags</p>
                                <div className="flex flex-wrap gap-2">
                                    {customTagsOnly.map((tag) => (
                                        <span
                                            key={tag}
                                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs bg-primary/10 text-primary border border-primary/25"
                                        >
                                            {tag}
                                            <button
                                                type="button"
                                                onClick={() => removeTag(tag)}
                                                className="p-0.5 rounded-full hover:bg-primary/20"
                                                aria-label={`Remove ${tag}`}
                                            >
                                                <X size={12} />
                                            </button>
                                        </span>
                                    ))}
                                </div>
                            </div>
                        )}

                        <div className="flex gap-2">
                            <input
                                value={customTag}
                                onChange={(e) => setCustomTag(e.target.value)}
                                onKeyDown={(e) => {
                                    if (e.key === 'Enter') {
                                        e.preventDefault();
                                        addCustomTag();
                                    }
                                }}
                                placeholder="Type a custom tag and press Enter"
                                className={fieldClass}
                            />
                            <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                className="normal-case tracking-normal shrink-0"
                                onClick={addCustomTag}
                                disabled={!normalizeTag(customTag)}
                            >
                                Add
                            </Button>
                        </div>
                        <div className="grid sm:grid-cols-2 gap-3 pt-1">
                            <label className="flex items-start gap-3 cursor-pointer rounded-lg border border-admin-border p-3 bg-admin-surface-alt">
                                <input
                                    type="checkbox"
                                    checked={form.isNew}
                                    onChange={(e) => update('isNew', e.target.checked)}
                                    className="mt-0.5 rounded border-line"
                                />
                                <span>
                                    <span className="text-sm font-medium text-ink">New arrival</span>
                                    <span className="text-xs text-admin-muted block mt-0.5">Highlight in new arrivals</span>
                                </span>
                            </label>
                            <label className="flex items-start gap-3 cursor-pointer rounded-lg border border-admin-border p-3 bg-admin-surface-alt">
                                <input
                                    type="checkbox"
                                    checked={form.isBestSeller}
                                    onChange={(e) => update('isBestSeller', e.target.checked)}
                                    className="mt-0.5 rounded border-line"
                                />
                                <span>
                                    <span className="text-sm font-medium text-ink">Best seller</span>
                                    <span className="text-xs text-admin-muted block mt-0.5">Show best seller badge</span>
                                </span>
                            </label>
                            <label className="flex items-start gap-3 cursor-pointer rounded-lg border border-admin-border p-3 bg-admin-surface-alt">
                                <input
                                    type="checkbox"
                                    checked={form.isTrendingPinned}
                                    onChange={(e) => update('isTrendingPinned', e.target.checked)}
                                    className="mt-0.5 rounded border-line"
                                />
                                <span>
                                    <span className="text-sm font-medium text-ink">Pin to Trending</span>
                                    <span className="text-xs text-admin-muted block mt-0.5">Force into the homepage &quot;Trending Now&quot; row, ahead of real sales data</span>
                                </span>
                            </label>
                        </div>
                    </OptionalSection>

                    <OptionalSection
                        icon={ShieldCheck}
                        title="Trust badges"
                        description="The whole badge row on the product page: quality highlights, free delivery, and returns. Turn off to hide it entirely for this product."
                        enabled={optional.badges}
                        onToggle={toggleBadgesSection}
                    >
                        <div className="flex flex-wrap gap-2">
                            {BADGE_OPTIONS.map((badge) => (
                                <button
                                    key={badge}
                                    type="button"
                                    onClick={() => toggleBadge(badge)}
                                    className={`px-3 py-1.5 rounded-full text-xs border transition-colors ${
                                        tagExists(form.badges, badge)
                                            ? 'bg-primary text-canvas border-primary'
                                            : 'border-admin-border text-admin-muted hover:border-primary/40 bg-white'
                                    }`}
                                >
                                    {resolveBadgeLabel(badge, siteContent)}
                                </button>
                            ))}
                        </div>

                        {customBadgesOnly.length > 0 && (
                            <div>
                                <p className="text-[10px] uppercase tracking-wider text-admin-muted mb-2">Custom badges</p>
                                <div className="flex flex-wrap gap-2">
                                    {customBadgesOnly.map((badge) => (
                                        <span
                                            key={badge}
                                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs bg-primary/10 text-primary border border-primary/25"
                                        >
                                            {badge}
                                            <button
                                                type="button"
                                                onClick={() => removeBadge(badge)}
                                                className="p-0.5 rounded-full hover:bg-primary/20"
                                                aria-label={`Remove ${badge}`}
                                            >
                                                <X size={12} />
                                            </button>
                                        </span>
                                    ))}
                                </div>
                            </div>
                        )}

                        <div className="flex gap-2">
                            <input
                                value={customBadge}
                                onChange={(e) => setCustomBadge(e.target.value)}
                                onKeyDown={(e) => {
                                    if (e.key === 'Enter') {
                                        e.preventDefault();
                                        addCustomBadge();
                                    }
                                }}
                                placeholder="Type a custom badge and press Enter"
                                className={fieldClass}
                            />
                            <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                className="normal-case tracking-normal shrink-0"
                                onClick={addCustomBadge}
                                disabled={!normalizeTag(customBadge)}
                            >
                                Add
                            </Button>
                        </div>
                        {form.badges.length === 0 && (
                            <p className="text-xs text-admin-muted">
                                No quality badges picked yet. The Free Delivery and Returns badges will still show. Turn the whole section off above to hide the row completely.
                            </p>
                        )}
                    </OptionalSection>

                    <OptionalSection
                        icon={CreditCard}
                        title="Payment options"
                        description="COD and online checkout for this product"
                        enabled={optional.payment}
                        onToggle={(v) => setOptionalSection('payment', v)}
                    >
                        <div className="space-y-3">
                            <label className="flex items-start gap-3 cursor-pointer rounded-lg border border-admin-border p-3 bg-admin-surface-alt">
                                <input
                                    type="checkbox"
                                    checked={form.codEnabled}
                                    onChange={(e) => update('codEnabled', e.target.checked)}
                                    className="mt-0.5 rounded border-line"
                                />
                                <span>
                                    <span className="text-sm font-medium text-ink">Cash on delivery</span>
                                    <span className="text-xs text-admin-muted block mt-0.5">Allow COD at checkout</span>
                                </span>
                            </label>
                            <label className="flex items-start gap-3 cursor-pointer rounded-lg border border-admin-border p-3 bg-admin-surface-alt">
                                <input
                                    type="checkbox"
                                    checked={form.onlinePaymentEnabled}
                                    onChange={(e) => update('onlinePaymentEnabled', e.target.checked)}
                                    className="mt-0.5 rounded border-line"
                                />
                                <span>
                                    <span className="text-sm font-medium text-ink">Online payment</span>
                                    <span className="text-xs text-admin-muted block mt-0.5">Allow Razorpay checkout</span>
                                </span>
                            </label>
                        </div>
                    </OptionalSection>
                </FormSection>

                </div>

                {/* One slim bar with the two things you can do here. (It used to repeat the price, category and image count that are
                    already on the page, and a second "Preview page" button that is already at the top.) */}
                <div className="sticky bottom-0 z-10 -mx-1 flex items-center justify-end gap-3 border-t border-admin-border bg-admin-surface px-1 py-3 after:absolute after:inset-x-0 after:top-full after:h-10 after:bg-admin-surface after:content-['']">
                    <Button
                        type="button"
                        variant="outline"
                        className="normal-case tracking-normal"
                        onClick={() => { if (!dirty || window.confirm('Discard the changes you made to this product?')) navigate(`${ADMIN_PATH}/products`); }}
                    >
                        Cancel
                    </Button>
                    <Button
                        type="submit"
                        variant="turmeric"
                        loading={saving}
                        disabled={uploading}
                        className="normal-case tracking-normal sm:min-w-[180px]"
                    >
                        {isNew ? 'Create product' : 'Save changes'}
                    </Button>
                </div>
            </form>

            {previewOpen && (
                <ProductPreviewDrawer isOpen onClose={() => setPreviewOpen(false)} product={previewDraft.product} missing={previewDraft.missing} />
            )}
        </div>
    );
}
