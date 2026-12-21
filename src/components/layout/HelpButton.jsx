import { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { CircleHelp, Headset, Mail, PackageSearch, Phone, X } from 'lucide-react';
import WhatsAppIcon from '@/components/ui/WhatsAppIcon';
import { ADMIN_PATH } from '@/contexts/AuthContext';
import { useSiteContent } from '@/contexts/SiteContentContext';
import { PREVIEW_PATH } from '@/utils/productPreview';
import { useWhatsApp } from '@/hooks/useWhatsApp';
import { cn } from '@/utils/formatPrice';
import { callNumber } from '@/utils/contactInfo';

const FIELD_TAGS = new Set(['INPUT', 'TEXTAREA', 'SELECT']);

/** True while a form field has focus, so the button never sits on what is being typed (or on a phone keyboard). */
function useFieldFocused() {
    const [focused, setFocused] = useState(false);
    useEffect(() => {
        const isField = (el) => el instanceof HTMLElement && FIELD_TAGS.has(el.tagName);
        const onIn = (e) => isField(e.target) && setFocused(true);
        const onOut = (e) => isField(e.target) && setFocused(false);
        document.addEventListener('focusin', onIn);
        document.addEventListener('focusout', onOut);
        return () => {
            document.removeEventListener('focusin', onIn);
            document.removeEventListener('focusout', onOut);
        };
    }, []);
    return focused;
}

// Pages with their own buy / pay bar fixed to the bottom of a phone screen: the button stays off there on phones (the desktop keeps it).
const HAS_BOTTOM_BAR = /^\/(product\/|offers\/|cart|checkout)/;
// The bag and the checkout keep their buttons and order summary in the corner, so the floating button is left off there on every screen.
const NEVER_SHOWN = /^\/(checkout|cart)/;

const item = 'flex min-h-12 items-center gap-3 rounded-xl px-3 text-small font-medium text-ink transition-colors hover:bg-primary-soft';

/**
 * The floating buttons in the bottom right corner of every shop page: a green WhatsApp button (only once the shop has saved a real number in
 * Admin → Content → Store details) stacked above "Need help?". Need help opens a small card with the quickest ways
 * to get an answer: chat on WhatsApp (only once the shop has saved a real number in Admin → Content → Store details), track an order,
 * the questions people ask most, the contact page and the shop's e-mail. It stays out of the way while a form field is being typed in.
 */
export default function HelpButton() {
    const { pathname } = useLocation();
    const { content } = useSiteContent();
    const { available: whatsappOn, getWhatsAppUrl } = useWhatsApp();
    const typing = useFieldFocused();
    const [open, setOpen] = useState(false);
    const ref = useRef(null);
    const email = content.contact?.email;
    const hours = content.contact?.businessHours;
    const call = callNumber(content.contact);

    useEffect(() => setOpen(false), [pathname]);
    useEffect(() => {
        if (!open) return undefined;
        const onPointer = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
        const onKey = (e) => { if (e.key === 'Escape') setOpen(false); };
        document.addEventListener('pointerdown', onPointer);
        document.addEventListener('keydown', onKey);
        return () => { document.removeEventListener('pointerdown', onPointer); document.removeEventListener('keydown', onKey); };
    }, [open]);

    if (pathname.startsWith(ADMIN_PATH) || pathname.startsWith(PREVIEW_PATH) || NEVER_SHOWN.test(pathname)) return null;

    return (
        <aside
            aria-label="Chat and help"
            ref={ref}
            className={cn(
                'fixed right-4 z-40 flex flex-col items-end gap-3 transition-[transform,opacity] duration-300 ease-out sm:right-6',
                'bottom-[max(1rem,env(safe-area-inset-bottom,0px))] lg:bottom-6',
                HAS_BOTTOM_BAR.test(pathname) && 'max-lg:hidden',
                typing && !open && 'pointer-events-none translate-y-4 opacity-0',
            )}
        >
            {open && (
                <div role="dialog" aria-label="Help" className="w-[min(20rem,calc(100vw-2rem))] animate-fade-up overflow-hidden rounded-2xl border border-line bg-surface shadow-lg">
                    <div className="flex items-start justify-between gap-3 bg-accent px-4 py-3.5">
                        <div>
                            <p className="font-display text-h4 leading-tight text-primary-deep">Need help?</p>
                            <p className="mt-0.5 text-caption text-ink/75">{hours ? `Support timings: ${hours}` : 'Choose how you would like to reach us'}</p>
                        </div>
                        <button type="button" onClick={() => setOpen(false)} aria-label="Close help" className="-mr-1 -mt-1 grid size-9 shrink-0 place-items-center rounded-full text-ink/70 hover:bg-white/50"><X size={18} /></button>
                    </div>
                    <ul className="space-y-0.5 p-2">
                        {whatsappOn && (
                            <li><a href={getWhatsAppUrl()} target="_blank" rel="noopener noreferrer" className={item} onClick={() => setOpen(false)}><span className="grid size-9 place-items-center rounded-full bg-[#25D366]/15"><WhatsAppIcon size={20} className="text-[#1FA855]" /></span>Chat with us on WhatsApp</a></li>
                        )}
                        <li><Link to="/track-order" className={item}><span className="grid size-9 place-items-center rounded-full bg-primary-tint text-primary"><PackageSearch size={18} aria-hidden="true" /></span>Track your order</Link></li>
                        <li><Link to="/faq" className={item}><span className="grid size-9 place-items-center rounded-full bg-primary-tint text-primary"><CircleHelp size={18} aria-hidden="true" /></span>Questions and answers</Link></li>
                        <li><Link to="/contact" className={item}><span className="grid size-9 place-items-center rounded-full bg-primary-tint text-primary"><Headset size={18} aria-hidden="true" /></span>Contact us</Link></li>
                        {call && <li><a href={call.href} className={item}><span className="grid size-9 place-items-center rounded-full bg-primary-tint text-primary"><Phone size={18} aria-hidden="true" /></span><span className="min-w-0 truncate">Call {call.display}</span></a></li>}
                        {email && <li><a href={`mailto:${email}`} className={item}><span className="grid size-9 place-items-center rounded-full bg-primary-tint text-primary"><Mail size={18} aria-hidden="true" /></span><span className="min-w-0 truncate">{email}</span></a></li>}
                    </ul>
                </div>
            )}
            {whatsappOn && !open && (
                <a
                    href={getWhatsAppUrl()}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label="Chat with us on WhatsApp"
                    className="group inline-flex size-[3.125rem] items-center justify-center gap-2 rounded-full bg-[#148040] text-white shadow-[0_8px_24px_-6px_rgba(18,140,70,0.6)] ring-[3px] ring-white transition-[transform,background-color] duration-200 hover:-translate-y-0.5 hover:bg-[#0F6A34] active:translate-y-0 active:scale-95 focus-visible:outline-none focus-visible:ring-[#1FA855] focus-visible:ring-offset-2 sm:h-14 sm:w-auto sm:min-w-[9.5rem] sm:px-5"
                >
                    <WhatsAppIcon size={26} />
                    <span className="hidden text-small font-semibold sm:inline">WhatsApp</span>
                </a>
            )}
            <button
                type="button"
                onClick={() => setOpen((v) => !v)}
                aria-expanded={open}
                aria-label={open ? 'Close help' : 'Need help? Open quick help'}
                className="group inline-flex h-12 items-center justify-center gap-2 rounded-full bg-primary px-3.5 text-white shadow-[0_8px_24px_-6px_rgba(96,36,96,0.55)] ring-[3px] ring-white transition-[transform,background-color] duration-200 hover:-translate-y-0.5 hover:bg-primary-hover active:translate-y-0 active:scale-95 focus-visible:outline-none focus-visible:ring-primary focus-visible:ring-offset-2 sm:h-14 sm:min-w-[9.5rem] sm:px-5"
            >
                {open ? <X size={22} aria-hidden="true" /> : <Headset size={22} aria-hidden="true" />}
                <span className="hidden text-small font-semibold sm:inline">{open ? 'Close' : 'Quick help'}</span>
            </button>
        </aside>
    );
}
