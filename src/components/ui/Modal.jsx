import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { useDialog } from '@/hooks/useDialog';
import { usePresence } from '@/hooks/usePresence';
import { cn } from '@/utils/formatPrice';

const sizes = {
    sm: 'max-w-md',
    md: 'max-w-2xl',
    lg: 'max-w-4xl',
};

/** `footer` stays on screen under the scrolling content, so a dialog's buttons are never hidden below a long list. */
export default function Modal({ isOpen, onClose, children, title, footer, size = 'md' }) {
    const panelRef = useDialog(isOpen, onClose);
    const { mounted, closing } = usePresence(isOpen);
    if (!mounted) return null;

    return createPortal(
        <div className={cn('fixed inset-0 z-[100] flex items-center justify-center p-4', closing && 'pointer-events-none')}>
            <div className={cn('absolute inset-0 bg-ink/50', closing ? 'animate-fade-out' : 'animate-fade-in')} onClick={onClose} aria-hidden="true" />
            <div
                ref={panelRef}
                role="dialog"
                aria-modal="true"
                aria-label={title}
                tabIndex={-1}
                className={cn('relative flex max-h-[90dvh] w-full flex-col rounded-xl bg-surface shadow-lg focus:outline-none', closing ? 'animate-fade-down' : 'animate-fade-up', sizes[size])}
            >
                <div className="flex items-center justify-between gap-4 border-b border-line px-6 py-4">
                    {title && <h3 className="text-h4">{title}</h3>}
                    <button type="button" onClick={onClose} className="-mr-2 ml-auto grid size-9 place-items-center rounded-full text-ink hover:bg-canvas-alt" aria-label="Close dialog">
                        <X size={18} />
                    </button>
                </div>
                <div className="min-h-0 overflow-y-auto overscroll-contain p-6">{children}</div>
                {footer && <div className="shrink-0 border-t border-line px-6 py-4">{footer}</div>}
            </div>
        </div>,
        document.body,
    );
}
