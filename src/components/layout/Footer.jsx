import { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Clock, Mail, MapPin, Phone } from 'lucide-react';
import WhatsAppIcon from '@/components/ui/WhatsAppIcon';
import Button from '@/components/ui/Button';
import Logo from '@/components/ui/Logo';
import InstagramIcon from '@/components/ui/InstagramIcon';
import { useSiteContent } from '@/contexts/SiteContentContext';
import { useToast } from '@/contexts/ToastContext';
import { useCategories } from '@/hooks/useApi';
import { useWhatsApp } from '@/hooks/useWhatsApp';
import { api } from '@/services/api';
import { fieldProps } from '@/utils/fieldRules';
import { cn } from '@/utils/formatPrice';
import { hasInstagramUrl } from '@/utils/socialLinks';
import { addressLines, callNumber, mapsHref } from '@/utils/contactInfo';
import { DEVELOPER_CREDIT, DEVELOPER_NAME, DEVELOPER_URL } from '@/constants';

const COLLECTION_LIMIT = 6;

/** Pages every shopper may need, linked from the footer whatever the admin's menu holds. */
const COMPANY_LINKS = [{ label: 'Our story', href: '/about' }, { label: 'Offers', href: '/offers' }, { label: 'Chikit Club Card', href: '/club' }, { label: 'Reviews', href: '/reviews' }];
const HELP_LINKS = [{ label: 'Track your order', href: '/track-order' }, { label: 'My account', href: '/account' }, { label: 'My orders', href: '/orders' }, { label: 'FAQ', href: '/faq' }, { label: 'Contact us', href: '/contact' }];
const POLICY_LINKS = [{ label: 'Privacy Policy', href: '/privacy' }, { label: 'Terms of Service', href: '/terms' }, { label: 'Shipping Policy', href: '/shipping-policy' }, { label: 'Returns & Refunds', href: '/refund-policy' }];
// The footer matches the navigation bar: the brand beige with the plum logo and plum / ink type.
const linkClass = 'inline-flex min-h-11 items-center text-small text-ink/80 transition-colors hover:text-primary';
const iconLink = 'grid size-11 place-items-center rounded-full bg-white/70 text-primary transition-colors hover:bg-primary hover:text-white';
const heading = 'mb-4 font-sans text-caption font-semibold uppercase tracking-[0.16em] text-primary';

function NewsletterForm() {
    const { showToast } = useToast();
    const [email, setEmail] = useState('');
    const [loading, setLoading] = useState(false);
    const [done, setDone] = useState(false);

    const submit = async (event) => {
        event.preventDefault();
        setLoading(true);
        try {
            await api.post('/api/newsletter/subscribe', { email, source: 'footer' });
            setDone(true);
            setEmail('');
        } catch (err) {
            // The server's own words when it has them ("Please enter a valid email address", "try again in a little while").
            showToast(err?.status >= 400 && err.status < 500 && err.message ? err.message : 'Could not subscribe. Please try again.', 'error');
        } finally {
            setLoading(false);
        }
    };

    if (done) return <p className="text-small font-medium text-primary" role="status">Thank you for subscribing!</p>;

    return (
        <form onSubmit={submit} className="flex gap-2">
            <label htmlFor="footer-email" className="sr-only">Email address</label>
            <input
                id="footer-email"
                type="email"
                required
                value={email}
                {...fieldProps({ kind: 'email', type: 'email' }, { onChange: (e) => setEmail(e.target.value) })}
                placeholder="Your email"
                autoComplete="email"
                className="h-11 min-w-0 flex-1 rounded-full border border-line-strong bg-surface px-4 text-small text-ink placeholder:text-placeholder focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
            />
            <Button type="submit" loading={loading}>Subscribe</Button>
        </form>
    );
}

export default function Footer() {
    const { content } = useSiteContent();
    const { pathname } = useLocation();
    // The home page already ends with its own sign-up card, so the footer does not repeat it right underneath.
    const homeHasSignup = pathname === '/' && content.sections?.newsletter !== false;
    const { social, footer, contact } = content;
    const { categories } = useCategories();
    const { available: whatsappOn, getWhatsAppUrl } = useWhatsApp();
    const instagramUrl = social.instagramUrl?.trim();
    const known = new Set(['/', '/shop', ...COMPANY_LINKS.map((l) => l.href), ...HELP_LINKS.map((l) => l.href)]);
    // The Club link goes with the Club: when the admin switches the Club off, the footer stops pointing to it.
    const clubOn = content.extras?.club?.enabled !== false;
    const companyLinks = [...COMPANY_LINKS.filter((l) => clubOn || l.href !== '/club'), ...(content.navLinks ?? []).filter((l) => !known.has(l.href) && !l.href.startsWith('/category'))];

    const collections = (categories.length > 0
        ? categories.map((c) => ({ id: c.slug || c.id, label: c.label }))
        : (content.navLinks ?? [])
            .filter((l) => l.href.startsWith('/category'))
            .map((l) => ({ id: l.href.replace('/category/', ''), label: l.label }))
    ).slice(0, COLLECTION_LIMIT);

    const call = callNumber(contact);
    const addr = addressLines(contact);
    const hours = contact?.businessHours?.trim();
    // The details a shopper looks for first. Each one appears only once it is filled in (Admin → Content → Store details).
    const reach = [
        call && { key: 'call', Icon: Phone, label: 'Call us', value: call.display, href: call.href },
        contact?.email && { key: 'email', Icon: Mail, label: 'Email us', value: contact.email, href: `mailto:${contact.email}` },
        hours && { key: 'hours', Icon: Clock, label: 'Support timings', value: hours },
        addr.length > 0 && { key: 'address', Icon: MapPin, label: 'Visit us', value: addr, href: mapsHref(contact) },
    ].filter(Boolean);

    return (
        <footer className="bg-accent pb-[calc(var(--tabbar-h,0px)+1.5rem)] text-ink lg:pb-0">
            {reach.length > 0 && (
                <div className="border-b border-primary/15">
                    <ul aria-label="Contact details" className="container-page grid gap-3 py-8 sm:grid-cols-2 lg:grid-cols-[repeat(auto-fit,minmax(15rem,1fr))] lg:gap-4">
                        {reach.map(({ key, Icon, label, value, href }) => {
                            const body = (
                                <>
                                    <span className="grid size-11 shrink-0 place-items-center rounded-full bg-primary text-white"><Icon size={19} aria-hidden="true" /></span>
                                    <span className="min-w-0">
                                        <span className="block text-caption font-semibold uppercase tracking-[0.14em] text-primary">{label}</span>
                                        <span className="mt-0.5 block break-words text-small font-medium leading-snug text-ink">
                                            {Array.isArray(value) ? value.map((line, i) => <span key={i} className="block">{line}</span>) : value}
                                        </span>
                                    </span>
                                </>
                            );
                            const card = 'flex min-h-[4.5rem] items-center gap-3.5 rounded-2xl bg-white/70 px-4 py-3';
                            return (
                                <li key={key} className="min-w-0">
                                    {href ? (
                                        <a href={href} {...(href.startsWith('http') ? { target: '_blank', rel: 'noopener noreferrer' } : {})} className={`${card} transition-colors hover:bg-white`}>{body}</a>
                                    ) : <div className={card}>{body}</div>}
                                </li>
                            );
                        })}
                    </ul>
                </div>
            )}
            <div className="container-page grid grid-cols-1 gap-10 py-12 sm:grid-cols-2 lg:grid-cols-12 lg:py-14">
                <div className="min-w-0 lg:col-span-3">
                    <Logo size="lg" linkToHome />
                    <p className="mt-4 max-w-xs text-small text-ink/75">{footer.description}</p>
                    <ul className="mt-5 flex flex-wrap gap-2">
                        {hasInstagramUrl(instagramUrl) && (
                            <li>
                                <a href={instagramUrl} target="_blank" rel="noopener noreferrer" className={iconLink} aria-label="Instagram">
                                    <InstagramIcon size={18} />
                                </a>
                            </li>
                        )}
                        {whatsappOn && <li>
                            <a href={getWhatsAppUrl()} target="_blank" rel="noopener noreferrer" className={iconLink} aria-label="WhatsApp">
                                <WhatsAppIcon size={18} />
                            </a>
                        </li>}
                    </ul>
                </div>

                <nav aria-label="Footer" className={cn('grid min-w-0 grid-cols-2 gap-x-6 gap-y-8 sm:col-span-2 sm:grid-cols-[1.35fr_1fr_1fr_1fr]', 'lg:col-span-9')}>
                    <div>
                        <h2 className={heading}>Shop</h2>
                        <ul className="space-y-1">
                            {collections.map((cat) => (
                                <li key={cat.id}><Link to={`/category/${cat.id}`} className={linkClass}>{cat.label}</Link></li>
                            ))}
                            <li><Link to="/shop" className={`${linkClass} font-semibold !text-primary underline-offset-4 hover:underline`}>Shop all</Link></li>
                        </ul>
                    </div>
                    <div>
                        <h2 className={heading}>Company</h2>
                        <ul className="space-y-1">
                            {companyLinks.map((item) => (
                                <li key={item.href}><Link to={item.href} className={linkClass}>{item.label}</Link></li>
                            ))}
                        </ul>
                    </div>
                    <div>
                        <h2 className={heading}>Help</h2>
                        <ul className="space-y-1">
                            {HELP_LINKS.map((item) => (
                                <li key={item.href}><Link to={item.href} className={linkClass}>{item.label}</Link></li>
                            ))}
                        </ul>
                    </div>
                    <div>
                        <h2 className={heading}>Policies</h2>
                        <ul className="space-y-1">
                            {POLICY_LINKS.map((item) => (
                                <li key={item.href}><Link to={item.href} className={linkClass}>{item.label}</Link></li>
                            ))}
                        </ul>
                    </div>
                </nav>

                <div className={homeHasSignup ? 'hidden' : 'min-w-0 sm:col-span-2 lg:col-span-12 lg:flex lg:items-center lg:justify-between lg:gap-10 lg:border-t lg:border-primary/15 lg:pr-44 lg:pt-10'}>
                    <div className="lg:max-w-md">
                        <h2 className={heading.replace('mb-4', 'mb-2')}>{footer.newsletterTitle}</h2>
                        <p className="mb-4 text-small text-ink/75 lg:mb-0">{footer.newsletterDescription}</p>
                    </div>
                    <div className="lg:w-full lg:max-w-md"><NewsletterForm /></div>
                </div>
            </div>

            <div className="border-t border-primary/15">
                <div className="container-page flex flex-col items-center justify-between gap-3 py-5 text-caption text-ink/70 sm:flex-row sm:pr-44">
                    <p>© {new Date().getFullYear()} {content.brandName}. All rights reserved.</p>
                    <p>
                        {DEVELOPER_CREDIT}{' '}
                        <a href={DEVELOPER_URL} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center px-1 font-medium text-primary underline-offset-4 hover:underline">{DEVELOPER_NAME}</a>
                    </p>
                </div>
            </div>
        </footer>
    );
}
