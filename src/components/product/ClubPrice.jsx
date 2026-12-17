import { Link } from 'react-router-dom';
import { Crown } from 'lucide-react';
import { useCart } from '@/contexts/CartContext';
import { useSiteContent } from '@/contexts/SiteContentContext';
import { formatPrice, cn } from '@/utils/formatPrice';

/**
 * The Chikit Club price on a product: members see it as their price (the badge), everyone else sees what joining would
 * save: "₹90 for Club members". Renders nothing when the product has no member price or the club is switched off.
 */
export default function ClubPrice({ memberPrice, className, compact = false }) {
    const { isMember } = useCart();
    const { content } = useSiteContent();
    const club = content.extras?.club;
    if (!memberPrice || club?.enabled === false) return null;

    if (isMember) {
        return (
            <span className={cn('inline-flex items-center gap-1 rounded-md bg-accent px-2 py-0.5 text-caption font-semibold text-primary-deep ring-1 ring-primary/25', className)}>
                <Crown size={12} aria-hidden="true" /> Chikit Club price
            </span>
        );
    }
    return (
        <Link
            to="/club"
            // A beige tag with a plum edge and the price in bold, so the member price stands out the way a supermarket's loyalty-card price does
            // (and is not mistaken for the plum Add to bag button beside it).
            className={cn('inline-flex items-center gap-1.5 whitespace-nowrap rounded-full bg-accent px-3 py-1 text-caption font-semibold text-primary-deep ring-1 ring-primary/30 transition-colors hover:bg-accent-hover', // compact: a small chip on a card; its tap area still grows to a thumb's size.
                // On a two-column phone grid the card is narrower than "₹404 Chikit Club price", so the chip may wrap onto a second line instead of being cut off.
                compact && "relative max-w-full whitespace-normal rounded-lg px-2 py-1 text-[11px] leading-tight before:absolute before:-inset-x-1 before:-inset-y-3 before:content-['']", className)}
        >
            <Crown size={compact ? 11 : 13} className="shrink-0 text-primary" aria-hidden="true" />
            <span className={cn('font-bold text-primary', compact ? 'text-small' : 'text-body')}>{formatPrice(memberPrice)}</span> <span className="font-medium">{compact ? 'Chikit Club price' : 'for Chikit Club members'}</span>
        </Link>
    );
}
