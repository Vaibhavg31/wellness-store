import { useMemo } from 'react';
import { useCart } from '@/contexts/CartContext';
import { useSiteContent } from '@/contexts/SiteContentContext';
import { useIntegrations } from '@/hooks/useIntegrations';

/**
 * How this bag can be paid, and what cash on delivery costs. One place for the rules, so the bag, the bag drawer and checkout always agree:
 * online payment needs the keys, the shop's switch and every item allowing it; cash on delivery needs the shop's switch and every item
 * allowing it. `codFeeSetting` is what the shop adds for cash on delivery (Admin → Website content → Delivery & returns).
 */
export function usePaymentPlan() {
    const { items } = useCart();
    const { content } = useSiteContent();
    const { razorpayReady } = useIntegrations();
    return useMemo(() => {
        const razorpayAvailable = Boolean(razorpayReady) && content.payments?.onlinePaymentEnabled !== false && items.every((i) => i.product.onlinePaymentEnabled !== false);
        const codAvailable = content.payments?.codEnabled !== false && items.every((i) => i.product.codEnabled !== false);
        const codFeeSetting = Math.max(0, Math.round(Number(content.extras?.delivery?.codFee) || 0));
        return { razorpayAvailable, codAvailable, codFeeSetting, codOnly: codAvailable && !razorpayAvailable };
    }, [content.payments, content.extras?.delivery?.codFee, items, razorpayReady]);
}
