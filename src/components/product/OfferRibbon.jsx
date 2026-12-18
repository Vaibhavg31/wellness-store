import { Link } from 'react-router-dom';
import { BadgeCheck, Crown, Tag, Truck } from 'lucide-react';
import Marquee from '@/components/ui/Marquee';
import { RIBBON_ICONS } from '@/components/home/FeatureRibbon';
import { useSiteContent } from '@/contexts/SiteContentContext';
import { deliveryRule } from '@/utils/delivery';

/**
 * A slow running ribbon right under the price on a product page. It starts with the product's own lines (the "Running ribbon" the admin
 * writes on the product's page, for example "100% Ayurvedic"), then the coupon line, the shop's announcements, the delivery promise and the
 * Chikit Club saving. The shop-wide lines come from the same admin settings as the top ribbon, so nothing needs writing twice; with nothing
 * to say it is not drawn. A line with no page of its own opens the shop.
 */
export default function OfferRibbon({ className, product }) {
    const { content } = useSiteContent();
    const { promo, extras } = content;
    const promoOn = promo?.enabled && content.sections?.promoBanner !== false;
    const clubOn = extras?.club?.enabled !== false;

    const own = (product?.highlights ?? []).filter((h) => h.title).map((h, i) => ({
        key: `own-${i}`,
        icon: RIBBON_ICONS[h.icon] ?? BadgeCheck,
        href: '',
        node: <>{h.title}{h.sub ? <span className="font-normal opacity-80"> · {h.sub}</span> : null}</>,
    }));
    const messages = [
        ...own,
        promoOn && promo.text && { key: 'promo', icon: Tag, href: promo.href || '/shop', node: <>{promo.text} <strong className="font-semibold tracking-wide">{promo.code}</strong>{promo.suffix ? ` ${promo.suffix}` : ''}</> },
        ...(extras?.announcements ?? []).map((a, i) => ({ key: `extra-${i}`, icon: Tag, href: a.href || '/shop', node: a.text })),
        content.delivery && { key: 'delivery', icon: Truck, href: '/shipping-policy', node: deliveryRule(content.delivery).short },
        clubOn && { key: 'club', icon: Crown, href: '/club', node: `${extras?.club?.cardName || 'Chikit Club'} members pay less on most products` },
    ].filter(Boolean);
    if (messages.length === 0) return null;

    return (
        <div role="region" aria-label="Offers" className={className}>
            <Marquee secondsPerItem={6} className="rounded-lg bg-primary-tint text-primary-deep">
                {messages.map(({ key, icon: Icon, href, node }) => {
                    const body = (
                        <span className="inline-flex items-center gap-2 px-5 py-2 text-caption font-medium sm:text-small">
                            <Icon size={14} className="shrink-0 text-primary" aria-hidden="true" />
                            {node}
                        </span>
                    );
                    return href
                        ? <Link key={key} to={href} className="inline-block hover:underline">{body}</Link>
                        : <span key={key} className="inline-block">{body}</span>;
                })}
            </Marquee>
        </div>
    );
}
