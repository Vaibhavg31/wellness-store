import { useEffect, useState } from 'react';
import { BadgeCheck, ShoppingBag, Sparkles, Trash2, Truck, X } from 'lucide-react';
import Drawer from '@/components/ui/Drawer';
import Button from '@/components/ui/Button';
import EmptyState from '@/components/ui/EmptyState';
import QuantityStepper from '@/components/ui/QuantityStepper';
import { limitMessageFor, lineLimit, useCart } from '@/contexts/CartContext';
import { useToast } from '@/contexts/ToastContext';
import { formatPrice } from '@/utils/formatPrice';
import CartLinePrice, { isClubLine } from '@/components/cart/CartLinePrice';
import ClubSavings from '@/components/cart/ClubSavings';
import { api, imageUrl } from '@/services/api';
import { couponPreview } from '@/utils/couponPreview';

/**
 * The coupon to suggest while none is applied: the one that saves the most on this bag, otherwise the one closest to unlocking.
 * Only regular-priced products count (offer boxes, pairs and bundles already have their own price).
 */
function pickBestOffer(coupons, bag) {
    const scored = coupons.map((offer) => ({ offer, preview: couponPreview(offer, bag) }));
    const ready = scored.filter((c) => c.preview.status === 'ready').sort((a, b) => (b.preview.saves || 0) - (a.preview.saves || 0));
    if (ready.length > 0) return { offer: ready[0].offer, qualifies: true, saves: ready[0].preview.saves };
    const short = scored.filter((c) => c.preview.status === 'short').sort((a, b) => a.preview.gap - b.preview.gap);
    if (short.length > 0) return { offer: short[0].offer, qualifies: false, gap: short[0].preview.gap };
    return null;
}

const lineKey = ({ product }) => `${product.id}-${product.variantId || ''}-${product.bundleId || ''}-${product.offerId || ''}-${product.offerGroup || ''}`;

export default function CartDrawer() {
    const {
        items, isDrawerOpen, closeCartDrawer, updateQuantity, removeFromCart, removeOfferGroup, removeBundleFromCart, itemCount, subtotal, eligibleSubtotal, discountAmount,
        showFreeDeliveryUpsell, amountUntilFreeDelivery, freeDeliveryProgress,
        couponCode, couponDetails, autoAppliedCoupon, applyCoupon, removeCoupon,
    } = useCart();
    const { showToast, dismissAll } = useToast();
    const [publicOffers, setPublicOffers] = useState([]);

    // The "Added to bag" toast has done its job once the bag itself is open.
    useEffect(() => { if (isDrawerOpen) dismissAll(); }, [isDrawerOpen, dismissAll]);
    const [applying, setApplying] = useState(false);

    useEffect(() => {
        if (!isDrawerOpen) return;
        api.get('/api/coupons/public').then(setPublicOffers).catch(() => setPublicOffers([]));
    }, [isDrawerOpen]);

    const best = !couponCode ? pickBestOffer(publicOffers, { subtotal, eligibleSubtotal }) : null;

    const quickApply = async (code) => {
        setApplying(true);
        const result = await applyCoupon(code);
        showToast(result.message || (result.valid ? 'Coupon applied' : 'Could not apply coupon'), result.valid ? 'success' : 'error');
        setApplying(false);
    };

    return (
        <Drawer
            isOpen={isDrawerOpen}
            onClose={closeCartDrawer}
            title="Your bag"
            subtitle={itemCount > 0 ? `${itemCount} item${itemCount === 1 ? '' : 's'}` : undefined}
            flush
        >
            {items.length === 0 ? (
                <div className="h-full overflow-y-auto overscroll-contain px-5 py-5 sm:px-6 sm:py-6">
                    <EmptyState icon={ShoppingBag} title="Your bag is empty" description="Add something Ayurvedic to get started." actionLabel="Browse products" actionHref="/shop" />
                </div>
            ) : (
                // Two stacked parts: the list scrolls, the totals and Checkout do not scroll at all. (They used to be a sticky footer
                // inside the scrolling list; a sticky footer stops at the list's padding, so a strip of the next product showed below
                // the Checkout button while scrolling.)
                <div className="flex h-full min-h-0 flex-col">
                    <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-5 sm:px-6 sm:py-6">
                    <ul className="divide-y divide-line">
                        {items.map((item, index) => (
                            <li key={lineKey(item)} className="flex gap-3 py-4 first:pt-0">
                                <img src={imageUrl(item.product.images?.[0])} alt="" width="64" height="64" className="size-16 shrink-0 rounded-md bg-canvas-alt object-cover" />
                                <div className="min-w-0 flex-1">
                                    <p className="line-clamp-2 text-small font-medium text-ink">{item.product.title}</p>
                                    {item.product.bundleTitle && <p className="mt-0.5 text-caption text-accent-ink">Part of {item.product.bundleTitle}</p>}
                                    {item.product.offerTitle && <p className="mt-0.5 text-caption text-accent-ink">{item.product.offerTitle}</p>}
                                    {item.product.offerKind === 'bogo' && <p className="mt-1 inline-flex rounded-full bg-success-tint px-2 py-0.5 text-caption font-semibold text-success">Buy {item.quantity / 2} + {item.quantity / 2} FREE</p>}
                                    {isClubLine(item.product) && <p className="mt-0.5 text-caption text-accent-ink">{item.product.offerGroup ? 'Box priced at your Chikit Club prices' : 'Chikit Club price'}</p>}
                                    <div className="mt-2 flex items-center justify-between gap-2">
                                        {item.product.bundleId || item.product.offerGroup ? (
                                            <span className="text-caption text-muted">Qty {item.quantity}</span>
                                        ) : (
                                            <QuantityStepper
                                                value={item.product.offerKind === 'bogo' ? item.quantity / 2 : item.quantity}
                                                min={1}
                                                max={lineLimit(item.product.stock, { pairs: item.product.offerKind === 'bogo' })}
                                                limitMessage={limitMessageFor(lineLimit(item.product.stock, { pairs: item.product.offerKind === 'bogo' }), { pairs: item.product.offerKind === 'bogo' })}
                                                onChange={(q) => updateQuantity(item.product.id, item.product.offerKind === 'bogo' ? q * 2 : q, { variantId: item.product.variantId, offerId: item.product.offerId })}
                                                className="scale-90 origin-left"
                                            />
                                        )}
                                        <CartLinePrice product={item.product} quantity={item.quantity} className="text-small" />
                                    </div>
                                </div>
                                {/* A bundle or box goes as one set: its button says so. A bundle shows it on its first line only. */}
                                {(!item.product.bundleId || items.findIndex((i) => i.product.bundleId === item.product.bundleId) === index) && (
                                    <button
                                        type="button"
                                        onClick={() => {
                                            if (item.product.bundleId) removeBundleFromCart(item.product.bundleId);
                                            else if (item.product.offerGroup) removeOfferGroup(item.product.offerGroup);
                                            else removeFromCart(item.product.id, { variantId: item.product.variantId, offerId: item.product.offerId });
                                        }}
                                        className="grid size-9 shrink-0 place-items-center self-start rounded-full text-muted hover:bg-danger-tint hover:text-danger"
                                        aria-label={item.product.bundleId ? `Remove the whole bundle ${item.product.bundleTitle}` : item.product.offerGroup ? `Remove the whole box with ${item.product.title}` : `Remove ${item.product.title}`}
                                        title={item.product.bundleId ? 'Remove the whole bundle' : item.product.offerGroup ? 'Remove the whole box' : undefined}
                                    >
                                        <Trash2 size={16} />
                                    </button>
                                )}
                            </li>
                        ))}
                    </ul>
                    </div>

                    {/* Always at the bottom of the drawer so Checkout stays in reach. On a very short screen (landscape) it scrolls on its own instead of squeezing the list away. */}
                    <div className="max-h-[60dvh] shrink-0 space-y-4 overflow-y-auto overscroll-contain border-t border-line bg-surface px-5 pb-5 pt-4 safe-area-pb sm:px-6 sm:pb-6">
                        {couponCode ? (
                            <div className="flex items-center justify-between gap-2 rounded-lg bg-success-tint px-3 py-2.5">
                                <span className="flex min-w-0 items-center gap-2 text-caption text-ink">
                                    <BadgeCheck size={16} className="shrink-0 text-success" />
                                    <span className="truncate">
                                        <strong className="font-mono">{couponCode}</strong> applied{discountAmount > 0 ? `: you save ${formatPrice(discountAmount)}` : couponDetails?.label ? `: ${couponDetails.label}` : ''}
                                        {autoAppliedCoupon && <span className="text-muted"> · added for you</span>}
                                    </span>
                                </span>
                                <button type="button" onClick={removeCoupon} className="grid size-8 shrink-0 place-items-center rounded-full text-muted hover:text-danger" aria-label="Remove coupon">
                                    <X size={14} />
                                </button>
                            </div>
                        ) : best?.offer && (
                            <div className="flex items-center justify-between gap-3 rounded-lg bg-accent-tint px-3 py-2.5">
                                <span className="flex min-w-0 items-center gap-2 text-caption text-ink">
                                    <Sparkles size={16} className="shrink-0 text-accent-ink" />
                                    <span>
                                        {best.qualifies ? (
                                            <>Use <strong className="font-mono">{best.offer.code}</strong> and save {best.saves > 0 ? formatPrice(best.saves) : best.offer.label.toLowerCase()}</>
                                        ) : (
                                            <>Add <strong>{formatPrice(best.gap)}</strong> more to use <strong className="font-mono">{best.offer.code}</strong></>
                                        )}
                                    </span>
                                </span>
                                {best.qualifies && (
                                    <Button size="sm" variant="outline" onClick={() => quickApply(best.offer.code)} loading={applying} className="shrink-0">Apply</Button>
                                )}
                            </div>
                        )}

                        {showFreeDeliveryUpsell && (
                            <div className="space-y-2 rounded-lg bg-canvas-alt px-3 py-2.5">
                                <p className="flex items-center gap-2 text-caption text-ink">
                                    <Truck size={14} className="shrink-0 text-primary" />
                                    Add <strong>{formatPrice(amountUntilFreeDelivery)}</strong> more for free delivery
                                </p>
                                <div className="h-1.5 overflow-hidden rounded-full bg-line" role="progressbar" aria-valuenow={Math.round(freeDeliveryProgress)} aria-valuemin={0} aria-valuemax={100}>
                                    <div className="h-full origin-left rounded-full bg-primary transition-transform duration-500" style={{ transform: `scaleX(${freeDeliveryProgress / 100})` }} />
                                </div>
                            </div>
                        )}

                        <ClubSavings onNavigate={closeCartDrawer} />

                        <p className="flex items-baseline justify-between">
                            <span className="text-small text-muted">Subtotal</span>
                            <span className="font-display text-h4 text-ink">{formatPrice(subtotal)}</span>
                        </p>

                        <div className="grid grid-cols-2 gap-3">
                            <Button to="/cart" onClick={closeCartDrawer} variant="outline" className="w-full">View bag</Button>
                            <Button to="/checkout" onClick={closeCartDrawer} className="w-full">Checkout</Button>
                        </div>
                    </div>
                </div>
            )}
        </Drawer>
    );
}
