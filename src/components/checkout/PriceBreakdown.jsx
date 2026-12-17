import { useCart } from '@/contexts/CartContext';
import { formatPrice } from '@/utils/formatPrice';
import { Truck } from 'lucide-react';
import { useSiteContent } from '@/contexts/SiteContentContext';
import { deliveryWindow } from '@/utils/delivery';
import ClubSavings from '@/components/cart/ClubSavings';

export default function PriceBreakdown({ showUpsell = true, totalClassName = 'text-primary', codFee = 0 }) {
    const {
        subtotal,
        deliveryFee,
        discountAmount,
        total,
        couponCode,
        couponBreakdown,
        couponOnlineBlocked,
        couponDetails,
        showFreeDeliveryUpsell,
        amountUntilFreeDelivery,
        freeDeliveryProgress,
        items,
    } = useCart();
    const { content } = useSiteContent();
    const eta = deliveryWindow(content.extras.delivery);
    // Total MRP (list prices), then what the offers and Chikit Club prices take off it, so Subtotal is never an unexplained number.
    const listTotal = items.reduce((sum, i) => sum + Math.max(i.product.originalPrice || 0, i.product.price) * i.quantity, 0);
    const listSavings = Math.max(0, listTotal - subtotal);
    const totalSavings = listSavings + discountAmount;

    return (
        <div className="space-y-3 text-sm sm:text-[15px]">
            <ClubSavings />
            {listSavings > 0 ? (
                <>
                    <div className="flex justify-between">
                        <span className="text-muted">Total MRP</span>
                        <span className="font-medium">{formatPrice(listTotal)}</span>
                    </div>
                    <div className="flex justify-between">
                        <span className="text-muted">Discount on MRP</span>
                        <span className="font-medium text-success">−{formatPrice(listSavings)}</span>
                    </div>
                </>
            ) : (
                <div className="flex justify-between">
                    <span className="text-muted">Subtotal</span>
                    <span className="font-medium">{formatPrice(subtotal)}</span>
                </div>
            )}
            {couponOnlineBlocked && (
                <div className="flex justify-between">
                    <span className="text-muted">Coupon{couponCode ? ` (${couponCode})` : ''}</span>
                    <span className="text-caption font-medium text-muted">Online payment only</span>
                </div>
            )}
            {discountAmount > 0 && (
                <div>
                    <div className="flex justify-between">
                        <span className="text-muted">Coupon{couponCode ? ` (${couponCode})` : ''}</span>
                        <span className="font-medium text-success">−{formatPrice(discountAmount)}</span>
                    </div>
                    {couponDetails?.onlineOnly && <p className="mt-0.5 text-caption text-muted">This coupon works with online payment only.</p>}
                    {couponBreakdown?.capped && <p className="mt-0.5 text-caption text-muted">Maximum coupon discount reached ({formatPrice(couponBreakdown.maxDiscount)})</p>}
                </div>
            )}
            <div className="flex justify-between">
                <span className="text-muted">Delivery</span>
                <span className={`font-medium ${deliveryFee === 0 ? 'text-success' : ''}`}>
                    {deliveryFee === 0 ? 'FREE' : formatPrice(deliveryFee)}
                </span>
            </div>
            {codFee > 0 && (
                <div className="flex justify-between">
                    <span className="text-muted">Cash on delivery charge</span>
                    <span className="font-medium">{formatPrice(codFee)}</span>
                </div>
            )}
            {showUpsell && showFreeDeliveryUpsell && (
                <div className="rounded-lg bg-canvas-alt border border-line/40 px-3 py-2.5 space-y-2">
                    <div className="flex items-center gap-2 text-sm text-ink">
                        <Truck size={13} className="text-accent-ink flex-shrink-0" />
                        <span>
                            Add <span className="font-medium">{formatPrice(amountUntilFreeDelivery)}</span> more for free delivery
                        </span>
                    </div>
                    <div className="h-1 rounded-full bg-line/60 overflow-hidden">
                        <div
                            className="h-full rounded-full bg-gradient-to-r from-accent/70 to-accent transition-all duration-500"
                            style={{ width: `${freeDeliveryProgress}%` }}
                        />
                    </div>
                </div>
            )}
            {totalSavings > 0 && (
                <p className="rounded-md bg-success-tint px-3 py-2 text-center text-small font-medium text-success">You are saving {formatPrice(totalSavings)} on this order</p>
            )}
            <div className="border-t border-line/60 pt-4 flex justify-between items-baseline font-display text-xl">
                <span className="text-base font-sans font-semibold text-ink">Total amount</span>
                <span className={totalClassName}>{formatPrice(Math.round((total + codFee) * 100) / 100)}</span>
            </div>
            <p className="-mt-2 text-right text-caption text-muted">Inclusive of all taxes</p>
            {eta && <p className="flex items-center gap-2 text-caption text-muted"><Truck size={13} className="text-primary" aria-hidden="true" /> Estimated delivery {eta}</p>}
        </div>
    );
}
