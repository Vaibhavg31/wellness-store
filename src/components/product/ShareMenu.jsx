import { useEffect, useRef, useState } from 'react';
import { Check, Copy, Mail, Share2 } from 'lucide-react';
import WhatsAppIcon from '@/components/ui/WhatsAppIcon';
import { useToast } from '@/contexts/ToastContext';
import { copyText } from '@/utils/copyText';
import { cn } from '@/utils/formatPrice';

const row = 'flex min-h-11 w-full items-center gap-3 px-4 text-left text-small text-ink transition-colors hover:bg-primary-soft';

/**
 * The Share button of a product: a small menu with WhatsApp, e-mail and copy link, plus the phone's own share sheet
 * (Instagram, Messages …) where the browser has one. The link is the product's own page.
 */
export default function ShareMenu({ product, className }) {
    const { showToast } = useToast();
    const [open, setOpen] = useState(false);
    const [copied, setCopied] = useState(false);
    const ref = useRef(null);
    const url = `${window.location.origin}/product/${product.id}`;
    const text = `${product.title} on Chikit`;
    const canShareNatively = typeof navigator !== 'undefined' && typeof navigator.share === 'function';

    useEffect(() => {
        if (!open) return undefined;
        const onPointer = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
        const onKey = (e) => { if (e.key === 'Escape') setOpen(false); };
        document.addEventListener('pointerdown', onPointer);
        document.addEventListener('keydown', onKey);
        return () => { document.removeEventListener('pointerdown', onPointer); document.removeEventListener('keydown', onKey); };
    }, [open]);

    const copy = async () => {
        const ok = await copyText(url);
        if (ok) { setCopied(true); setTimeout(() => setCopied(false), 1800); showToast('Link copied', 'success'); } else showToast(url, 'info');
        setOpen(false);
    };
    const nativeShare = async () => {
        setOpen(false);
        try { await navigator.share({ title: product.title, text, url }); } catch { /* closed the share sheet */ }
    };

    return (
        <div ref={ref} className={cn('relative w-full sm:w-auto', className)}>
            <button type="button" onClick={() => setOpen((v) => !v)} aria-haspopup="menu" aria-expanded={open} aria-label="Share this product" className="flex h-11 w-full items-center justify-center gap-2 rounded-full border border-line-strong text-ink transition-colors hover:border-primary hover:text-primary sm:size-12 sm:w-12 sm:shrink-0 lg:size-11 lg:w-11">
                <Share2 size={19} />
                <span className="text-small font-medium sm:hidden">Share</span>
            </button>
            {open && (
                <div role="menu" aria-label="Share this product" className="absolute bottom-full right-0 z-30 mb-2 w-56 animate-fade-in overflow-hidden rounded-xl border border-line bg-surface py-1 shadow-lg">
                    <a role="menuitem" className={row} target="_blank" rel="noopener noreferrer" href={`https://wa.me/?text=${encodeURIComponent(`${text}\n${url}`)}`} onClick={() => setOpen(false)}>
                        <WhatsAppIcon size={18} className="text-[#1FA855]" /> WhatsApp
                    </a>
                    <a role="menuitem" className={row} href={`mailto:?subject=${encodeURIComponent(text)}&body=${encodeURIComponent(`${text}\n${url}`)}`} onClick={() => setOpen(false)}>
                        <Mail size={18} className="text-muted" aria-hidden="true" /> Email
                    </a>
                    <button type="button" role="menuitem" className={row} onClick={copy}>
                        {copied ? <Check size={18} className="text-success" aria-hidden="true" /> : <Copy size={18} className="text-muted" aria-hidden="true" />} Copy link
                    </button>
                    {canShareNatively && (
                        <button type="button" role="menuitem" className={cn(row, 'border-t border-line')} onClick={nativeShare}>
                            <Share2 size={18} className="text-muted" aria-hidden="true" /> More apps…
                        </button>
                    )}
                </div>
            )}
        </div>
    );
}
