import { MapPin, Mail, MessageCircle, PackageCheck, Truck } from 'lucide-react';
import Button from '@/components/ui/Button';
import VerifyAnimation from '@/components/ui/VerifyAnimation';
import OrderLineItems from '@/components/orders/OrderLineItems';
import { useSiteContent } from '@/contexts/SiteContentContext';
import { useIntegrations } from '@/hooks/useIntegrations';
import { useWhatsApp } from '@/hooks/useWhatsApp';
import { deliveryWindow } from '@/utils/delivery';
import { formatIndianAddress } from '@/utils/formatAddress';
import { formatPrice } from '@/utils/formatPrice';

/**
 * Confirmation shown in place of the checkout form once an order is placed. Like the big shops, it repeats what was ordered:
 * the items, what was charged (or what to pay at the door), where it is going and when it should arrive, so the shopper
 * can check it without opening another page. It only promises a confirmation by email or WhatsApp while one of them is set up.
 */
export default function OrderPlaced({ placed }) {
    const { content } = useSiteContent();
    const { emailReady } = useIntegrations();
    const { available: whatsappReady } = useWhatsApp();
    const paidOnline = placed.payment === 'razorpay';
    const eta = deliveryWindow(content.extras.delivery);
    const shipping = placed.shipping || {};
    const address = formatIndianAddress(shipping, { multiline: true });
    const confirmedBy = emailReady && whatsappReady ? 'email and WhatsApp' : emailReady ? 'email' : whatsappReady ? 'WhatsApp' : '';
    const steps = [
        confirmedBy && { icon: confirmedBy === 'WhatsApp' ? MessageCircle : Mail, text: `We confirm your order by ${confirmedBy}.` },
        { icon: PackageCheck, text: 'Your order is packed and handed to the courier.' },
        { icon: Truck, text: eta ? `It reaches you by ${eta}.` : 'You can follow it live from your orders page.' },
    ].filter(Boolean);

    return (
        <div className="container-page py-10 sm:py-16">
            <div className="mx-auto max-w-lg animate-fade-up" role="status">
                <div className="text-center">
                    <VerifyAnimation size={88} className="mx-auto mb-6 text-success" />
                    <h1 className="mb-3 text-h2">{paidOnline ? 'Payment successful' : 'Order confirmed'}</h1>
                    <p className="mb-2 text-muted">Thank you, {shipping.name}. Your order is confirmed.</p>
                    <p className="mb-6 text-small text-ink">Order ID: <strong className="font-mono">{placed.id}</strong></p>
                </div>

                <section className="mb-4 rounded-lg border border-line bg-surface p-4 sm:p-5" aria-labelledby="placed-items">
                    <h2 id="placed-items" className="mb-3 font-sans text-h4">Your order</h2>
                    <OrderLineItems items={placed.items} compact />
                    <dl className="mt-4 space-y-2 border-t border-line pt-4 text-small">
                        <div className="flex justify-between text-muted"><dt>Subtotal</dt><dd>{formatPrice(placed.subtotal)}</dd></div>
                        {placed.discountAmount > 0 && (
                            <div className="flex justify-between text-success"><dt>Coupon{placed.couponCode ? ` (${placed.couponCode})` : ''}</dt><dd>−{formatPrice(placed.discountAmount)}</dd></div>
                        )}
                        <div className="flex justify-between text-muted"><dt>Delivery</dt><dd>{placed.deliveryFee > 0 ? formatPrice(placed.deliveryFee) : 'Free'}</dd></div>
                        {placed.codFee > 0 && <div className="flex justify-between text-muted"><dt>Cash on delivery charge</dt><dd>{formatPrice(placed.codFee)}</dd></div>}
                        <div className="flex justify-between pt-1 font-display text-h4 text-ink"><dt>Total</dt><dd>{formatPrice(placed.total)}</dd></div>
                        <p className="pt-1 text-caption text-muted">
                            {paidOnline ? 'Paid online. Nothing more to pay.' : `Pay ${formatPrice(placed.total)} in cash when your order arrives.`}
                        </p>
                    </dl>
                </section>

                {address && (
                    <section className="mb-4 rounded-lg border border-line bg-surface p-4 sm:p-5" aria-labelledby="placed-address">
                        <h2 id="placed-address" className="mb-2 flex items-center gap-2 font-sans text-h4"><MapPin size={18} aria-hidden="true" /> Delivering to</h2>
                        <p className="font-medium text-ink">{shipping.name}</p>
                        <p className="whitespace-pre-line text-small text-muted">{address}</p>
                        {shipping.phone && <p className="mt-1 text-small text-muted">{shipping.phone}</p>}
                    </section>
                )}

                <ol className="mb-8 space-y-3 rounded-lg border border-line bg-surface p-4 text-left">
                    <li className="eyebrow">What happens next</li>
                    {steps.map(({ icon: Icon, text }) => (
                        <li key={text} className="flex items-start gap-3 text-small text-ink">
                            <span className="grid size-8 shrink-0 place-items-center rounded-full bg-primary-tint text-primary"><Icon size={16} aria-hidden="true" /></span>
                            <span className="pt-1">{text}</span>
                        </li>
                    ))}
                </ol>

                <div className="flex flex-col justify-center gap-3 sm:flex-row">
                    <Button to={`/orders/${placed.id}`}>Track your order</Button>
                    <Button to="/shop" variant="outline">Continue shopping</Button>
                </div>
            </div>
        </div>
    );
}
