import { useRef, useState } from 'react';
import { useToast } from '@/contexts/ToastContext';
import { cn } from '@/utils/formatPrice';
import { typedCount } from '@/utils/fieldRules';

/**
 * The count in the middle of a − / + stepper. It can also be typed: tap it, key in the number, then press Enter or tap
 * anywhere else. Nothing changes until then, so clearing the box to type a new number never empties the bag. A number
 * above `max` is brought down to it and `limitMessage` says why; Escape puts the old number back.
 */
export default function CountField({ value, min = 1, max = 99, onCommit, limitMessage, label = 'Quantity', className }) {
    const { showToast } = useToast();
    const [draft, setDraft] = useState(null);
    const cancelled = useRef(false);

    const commit = () => {
        const text = draft;
        setDraft(null);
        if (cancelled.current) {
            cancelled.current = false;
            return;
        }
        if (text === null) return;
        const { next, overLimit } = typedCount(text, { value, min, max });
        if (overLimit && limitMessage) showToast(limitMessage, 'info');
        if (next !== value) onCommit(next);
    };

    return (
        <input
            type="text"
            inputMode="numeric"
            pattern="[0-9]*"
            autoComplete="off"
            enterKeyHint="done"
            aria-label={label}
            value={draft ?? String(value)}
            onFocus={(e) => e.target.select()}
            onClick={(e) => e.target.select()}
            onChange={(e) => setDraft(e.target.value.replace(/\D/g, '').replace(/^0+(?=\d)/, '').slice(0, 3))}
            onBlur={commit}
            onKeyDown={(e) => {
                if (e.key === 'Enter') {
                    e.preventDefault();
                    e.currentTarget.blur();
                } else if (e.key === 'Escape') {
                    // Only the typing is undone: the bag drawer behind it stays open.
                    e.stopPropagation();
                    cancelled.current = true;
                    e.currentTarget.blur();
                }
            }}
            className={cn('w-10 min-w-0 cursor-text rounded-md border border-transparent bg-transparent p-0 text-center font-semibold tabular-nums hover:border-primary/30 focus:border-primary focus:bg-white focus:outline-none focus:ring-2 focus:ring-primary/40', className)}
        />
    );
}
