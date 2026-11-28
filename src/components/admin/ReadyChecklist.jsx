import { Check, Circle } from 'lucide-react';

/** What a product needs before it can be sold, ticked off as the form is filled in. */
export default function ReadyChecklist({ items }) {
    const missing = items.filter((item) => !item.done).length;
    return (
        <section aria-label="Ready to sell" className={`rounded-xl border p-3 sm:p-4 ${missing ? 'border-admin-border bg-admin-surface' : 'border-success/30 bg-success-tint'}`}>
            <p className="mb-2 text-sm font-semibold text-ink">{missing ? `${missing} thing${missing === 1 ? '' : 's'} left to fill in` : 'Ready to sell'}</p>
            <ul className="flex flex-wrap gap-2">
                {items.map(({ label, done }) => (
                    <li key={label} className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium ${done ? 'border-success/30 bg-white text-success' : 'border-admin-border bg-admin-surface-alt text-admin-muted'}`}>
                        {done ? <Check size={13} aria-hidden="true" /> : <Circle size={11} aria-hidden="true" />}
                        {label}
                        <span className="sr-only">{done ? ' filled in' : ' still needed'}</span>
                    </li>
                ))}
            </ul>
        </section>
    );
}
