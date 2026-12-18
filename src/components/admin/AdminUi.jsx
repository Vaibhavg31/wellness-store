import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { Calendar, Check, MoreHorizontal, Save, Search, X } from 'lucide-react';
import Button from '@/components/ui/Button';
import { cn } from '@/utils/formatPrice';

const STAT_TONES = {
    turmeric: { value: 'text-accent-ink', accent: 'border-l-accent' },
    blue: { value: 'text-info', accent: 'border-l-info' },
    amber: { value: 'text-warning', accent: 'border-l-warning' },
    emerald: { value: 'text-primary', accent: 'border-l-success' },
    red: { value: 'text-danger', accent: 'border-l-danger' },
    forest: { value: 'text-primary', accent: 'border-l-primary' },
    default: { value: 'text-ink', accent: 'border-l-admin-border' },
};

const SUMMARY_COLS = {
    2: 'sm:grid-cols-2',
    3: 'sm:grid-cols-3',
    4: 'sm:grid-cols-2 lg:grid-cols-4',
    5: 'sm:grid-cols-3 lg:grid-cols-5',
    6: 'sm:grid-cols-3 lg:grid-cols-6',
};

export const adminControlClass =
    'admin-control text-sm text-ink placeholder:text-admin-placeholder';

export function AdminPageHeader({ title, subtitle, actions }) {
    return (
        <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4 mb-6">
            <div>
                <h1 className="text-xl sm:text-2xl font-semibold text-ink tracking-tight max-lg:hidden">{title}</h1>
                <span aria-hidden="true" className="mt-2 block h-[3px] w-8 rounded-full bg-accent max-lg:hidden" />
                {subtitle && <p className="text-admin-muted text-sm mt-1 max-lg:mt-0">{subtitle}</p>}
            </div>
            {actions && <div className="flex flex-wrap gap-2 shrink-0">{actions}</div>}
        </div>
    );
}

export function AdminSummaryGrid({ stats, columns = 4, className }) {
    return (
        <div className={cn('grid grid-cols-2 gap-3 mb-6', SUMMARY_COLS[columns] || SUMMARY_COLS[4], className)}>
            {stats.map((stat) => {
                const tone = STAT_TONES[stat.tone] || STAT_TONES.default;
                return (
                    <div
                        key={stat.label}
                        className={cn('admin-stat-card border-l-[3px]', tone.accent)}
                    >
                        <p className="admin-stat-card-label">{stat.label}</p>
                        <p className={cn('admin-stat-card-value', stat.color || tone.value)}>
                            {stat.value}
                        </p>
                        {stat.sub && (
                            <p className="text-[11px] text-admin-muted mt-1 font-medium">{stat.sub}</p>
                        )}
                    </div>
                );
            })}
        </div>
    );
}

export function AdminStatStrip(props) {
    return <AdminSummaryGrid {...props} />;
}

export function AdminFilterBar({ children, footer, className }) {
    return (
        <div className={cn('admin-filter-bar', className)}>
            <div className="admin-filter-bar-row">{children}</div>
            {footer && <div className="admin-filter-bar-footer">{footer}</div>}
        </div>
    );
}

export function AdminToolbar(props) {
    return <AdminFilterBar {...props} />;
}

export function AdminSearchInput({ value, onChange, placeholder, className }) {
    return (
        <div className={cn('relative flex-1 min-w-[12rem]', className)}>
            <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-admin-muted pointer-events-none" />
            <input
                type="search"
                value={value}
                onChange={(e) => onChange(e.target.value)}
                placeholder={placeholder}
                className={cn(adminControlClass, 'w-full pl-9 pr-9 py-2')}
                aria-label={placeholder}
            />
            {value && (
                <button
                    type="button"
                    onClick={() => onChange('')}
                    className="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded-md text-admin-muted hover:text-ink hover:bg-admin-surface-alt"
                    aria-label="Clear search"
                >
                    <X size={14} />
                </button>
            )}
        </div>
    );
}

export function AdminSelect({ value, onChange, options, className, id, 'aria-label': ariaLabel }) {
    return (
        <select
            id={id}
            value={value}
            onChange={onChange}
            aria-label={ariaLabel ?? (id ? undefined : options[0]?.label)}
            className={cn(adminControlClass, 'min-w-[9rem] py-2 px-3 cursor-pointer', className)}
        >
            {options.map((o) => (
                <option key={o.value ?? o.label} value={o.value}>{o.label}</option>
            ))}
        </select>
    );
}

export function AdminDateInput({ value, onChange, label, title, className, min, max }) {
    return (
        <div className={cn('admin-date-field', className)}>
            {label && <span className="admin-date-label">{label}</span>}
            <div className="admin-date-input-wrap">
                <Calendar size={14} className="admin-date-icon" aria-hidden />
                <input
                    type="date"
                    value={value}
                    onChange={onChange}
                    title={title || label}
                    aria-label={title || label}
                    min={min}
                    max={max}
                    className={cn(adminControlClass, 'admin-date-input py-2 pl-8 pr-2')}
                />
            </div>
        </div>
    );
}

export function AdminDateRange({ from, to, onFromChange, onToChange, className }) {
    return (
        <div className={cn('admin-date-range', className)}>
            <AdminDateInput label="From" value={from} onChange={onFromChange} />
            <span className="admin-date-sep" aria-hidden>to</span>
            <AdminDateInput label="To" value={to} onChange={onToChange} min={from || undefined} />
        </div>
    );
}

export function AdminClearButton({ onClick, label = 'Clear', className }) {
    return (
        <button
            type="button"
            onClick={onClick}
            className={cn(
                'inline-flex items-center gap-1 text-sm text-admin-muted hover:text-ink px-2 py-2 shrink-0 font-medium transition-colors rounded-lg hover:bg-admin-surface-alt',
                className,
            )}
        >
            <X size={14} /> {label}
        </button>
    );
}

export function AdminTableShell({ children, className }) {
    return <div className={cn('admin-table-shell', className)}>{children}</div>;
}

export function AdminLoadingState() {
    return (
        <div className="flex items-center justify-center py-20">
            <div className="w-7 h-7 border-2 border-primary/15 border-t-primary rounded-full animate-spin" />
        </div>
    );
}

export function AdminEmptyState({ icon: Icon, title, description }) {
    return (
        <div className="text-center py-16 px-6">
            {Icon && <Icon size={32} className="text-admin-muted/35 mx-auto mb-3" strokeWidth={1.25} />}
            <p className="text-ink font-medium text-sm">{title}</p>
            {description && <p className="text-sm text-admin-muted mt-1 max-w-sm mx-auto">{description}</p>}
        </div>
    );
}

export function AdminErrorBanner({ message, onDismiss }) {
    if (!message) return null;
    return (
        <div className="mb-4 p-3 rounded-lg bg-danger-tint border border-danger/30 flex items-start gap-3 text-danger text-sm" role="alert">
            <div className="flex-1">
                <p className="font-medium">Something went wrong</p>
                <p className="mt-0.5 opacity-90">{message}</p>
            </div>
            {onDismiss && (
                <button type="button" onClick={onDismiss} className="p-1 hover:bg-danger-tint rounded-md shrink-0">
                    <X size={16} />
                </button>
            )}
        </div>
    );
}

export function AdminQuickLink({ to, icon: Icon, label, value, sub, highlight }) {
    return (
        <Link
            to={to}
            className={cn(
                'admin-quick-link block rounded-xl p-4 transition-all duration-150',
                highlight && 'admin-quick-link-highlight',
            )}
        >
            {Icon && <Icon size={18} className={highlight ? 'text-accent-ink mb-2.5' : 'text-primary mb-2.5'} strokeWidth={1.5} />}
            <p className="text-xl font-semibold text-ink tabular-nums">{value}</p>
            <p className="text-sm text-admin-muted font-medium mt-0.5">{label}</p>
            {sub && <p className="text-xs text-accent-ink mt-1 font-semibold">{sub}</p>}
        </Link>
    );
}

const ICON_BTN_VARIANTS = {
    default: 'text-ink hover:bg-admin-surface-alt',
    success: 'text-primary hover:bg-primary/10',
    warning: 'text-accent-ink hover:bg-accent/10',
    danger: 'text-danger hover:bg-danger-tint',
};

export function AdminIconButton({ onClick, icon: Icon, variant = 'default', title, size = 16, className, disabled = false }) {
    return (
        <button
            type="button"
            onClick={onClick}
            title={title}
            aria-label={title}
            disabled={disabled}
            className={cn('inline-grid size-9 max-sm:size-11 place-items-center rounded-lg transition-colors disabled:opacity-30 disabled:pointer-events-none', ICON_BTN_VARIANTS[variant], className)}
        >
            <Icon size={size} />
        </button>
    );
}

export function AdminStatusPill({ children, tone = 'default' }) {
    const tones = {
        success: 'bg-primary/10 text-primary',
        warning: 'bg-warning-tint text-warning',
        muted: 'bg-admin-surface-alt text-admin-muted',
        forest: 'bg-primary/8 text-primary',
        danger: 'bg-danger-tint text-danger',
        default: 'bg-admin-surface-alt text-ink',
    };
    return (
        <span className={cn('inline-flex items-center px-2 py-0.5 rounded-md text-xs font-medium', tones[tone])}>
            {children}
        </span>
    );
}

export function AdminPromoCard({ to, icon: Icon, title, description }) {
    return (
        <Link to={to} className="admin-promo-card block mb-6 group">
            <div className="flex items-center gap-4">
                <div className="w-10 h-10 rounded-lg bg-primary/10 flex items-center justify-center shrink-0 group-hover:bg-primary/15 transition-colors">
                    <Icon size={18} className="text-primary" />
                </div>
                <div>
                    <p className="font-semibold text-ink group-hover:text-primary transition-colors">{title}</p>
                    <p className="text-sm text-admin-muted mt-0.5">{description}</p>
                </div>
            </div>
        </Link>
    );
}

export function AdminSaveBar({
    hasChanges,
    saving,
    saved,
    onSave,
    saveLabel = 'Save changes',
    className,
    sticky = false,
}) {
    const bar = (
        <motion.div
            layout
            className={cn(
                'flex items-center gap-3 flex-wrap',
                sticky && 'justify-between sm:justify-end',
                className,
            )}
        >
            <AnimatePresence mode="wait">
                {hasChanges && !saved && !saving && (
                    <motion.span
                        key="unsaved"
                        initial={{ opacity: 0, x: -8 }}
                        animate={{ opacity: 1, x: 0 }}
                        exit={{ opacity: 0, x: -8 }}
                        transition={{ duration: 0.2 }}
                        className="inline-flex items-center gap-1.5 text-sm font-medium text-warning"
                    >
                        <span className="w-1.5 h-1.5 rounded-full bg-warning shrink-0 animate-pulse" aria-hidden />
                        Unsaved changes
                    </motion.span>
                )}
                {saved && !hasChanges && !saving && (
                    <motion.span
                        key="saved"
                        initial={{ opacity: 0, scale: 0.92 }}
                        animate={{ opacity: 1, scale: 1 }}
                        exit={{ opacity: 0, scale: 0.92 }}
                        transition={{ duration: 0.25, ease: [0.25, 0.46, 0.45, 0.94] }}
                        className="inline-flex items-center gap-1.5 text-sm font-medium text-primary"
                    >
                        <Check size={14} strokeWidth={2.5} aria-hidden />
                        Saved successfully
                    </motion.span>
                )}
                {saving && (
                    <motion.span
                        key="saving"
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0 }}
                        className="inline-flex items-center gap-1.5 text-sm font-medium text-admin-muted"
                    >
                        <span className="w-3.5 h-3.5 border-2 border-primary/20 border-t-primary rounded-full animate-spin shrink-0" aria-hidden />
                        Saving…
                    </motion.span>
                )}
            </AnimatePresence>
            <Button
                variant="turmeric"
                onClick={onSave}
                disabled={saving || (!hasChanges && !saved)}
                loading={saving}
                className="gap-2 min-w-[9rem] transition-all duration-300"
            >
                {!saving && (saved ? <Check size={16} /> : <Save size={16} />)}
                {saving ? 'Saving…' : saved ? 'Saved!' : saveLabel}
            </Button>
        </motion.div>
    );

    // The Save button itself is always rendered (disabled until there's
    // something to save) so it's a reliable, findable, permanent fixture,
    // it used to disappear entirely with nothing on screen when there were
    // no changes yet, which read as "there is no Save button".
    if (!sticky) {
        return bar;
    }

    // Portaled straight to <body>: every admin page is wrapped in a
    // framer-motion page-transition div (PageTransition.jsx) that animates
    // via `transform`, and CSS makes any transformed ancestor the containing
    // block for `position: fixed` descendants, so without the portal this
    // bar would be "fixed" to the bottom of that (possibly very tall,
    // scrollable) page wrapper instead of the actual browser viewport,
    // requiring a scroll to ever see it. Portaling escapes that entirely.
    return createPortal(
        <div className="fixed bottom-0 left-0 right-0 z-40 lg:left-[15.5rem] border-t border-admin-border bg-canvas/95 backdrop-blur-md shadow-[0_-8px_32px_rgba(0,0,0,0.08)] px-4 sm:px-6 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
            {bar}
        </div>,
        document.body,
    );
}

/**
 * Filter tabs with live counts ("All 10 · Live 8 · Hidden 2"). Replaces rows of stat cards that only repeated what the table
 * below already shows, and doubles as the status filter.
 */
export function AdminTabs({ tabs, value, onChange, label = 'Filter' }) {
    return (
        <div role="tablist" aria-label={label} className="mb-4 flex gap-1.5 max-sm:-mx-4 max-sm:overflow-x-auto max-sm:px-4 max-sm:pb-1 max-sm:[scrollbar-width:none] sm:flex-wrap">
            {tabs.map((tab) => {
                const active = tab.value === value;
                return (
                    <button
                        key={tab.value}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        onClick={() => onChange(tab.value)}
                        className={cn(
                            'inline-flex min-h-9 shrink-0 items-center gap-2 whitespace-nowrap rounded-full border px-3.5 text-sm font-medium transition-colors max-sm:min-h-11',
                            active ? 'border-primary bg-primary text-white' : 'border-admin-border bg-admin-surface text-ink hover:border-primary/50',
                        )}
                    >
                        {tab.label}
                        {typeof tab.count === 'number' && (
                            <span className={cn('rounded-full px-1.5 text-xs tabular-nums', active ? 'bg-white/20 text-white' : 'bg-admin-surface-alt text-admin-muted')}>{tab.count}</span>
                        )}
                    </button>
                );
            })}
        </div>
    );
}

/** A "⋯" button that opens a small menu of the less common actions (duplicate, delete…), so each row shows one clear primary action. */
export function AdminMenu({ items, label = 'More actions' }) {
    const [open, setOpen] = useState(false);
    const root = useRef(null);

    useEffect(() => {
        if (!open) return undefined;
        const onPointer = (event) => { if (!root.current?.contains(event.target)) setOpen(false); };
        const onKey = (event) => { if (event.key === 'Escape') setOpen(false); };
        document.addEventListener('pointerdown', onPointer);
        document.addEventListener('keydown', onKey);
        return () => { document.removeEventListener('pointerdown', onPointer); document.removeEventListener('keydown', onKey); };
    }, [open]);

    return (
        <div ref={root} className="relative inline-block text-left">
            <button
                type="button"
                onClick={() => setOpen((v) => !v)}
                aria-haspopup="menu"
                aria-expanded={open}
                aria-label={label}
                className="inline-grid size-9 place-items-center rounded-lg text-admin-muted transition-colors hover:bg-admin-surface-alt hover:text-ink"
            >
                <MoreHorizontal size={18} />
            </button>
            {open && (
                <ul role="menu" className="absolute right-0 top-full z-30 mt-1 w-48 rounded-lg border border-admin-border-light bg-admin-surface p-1 shadow-lg">
                    {items.map((item) => {
                        const Icon = item.icon;
                        return (
                            <li key={item.label} role="none">
                                <button
                                    type="button"
                                    role="menuitem"
                                    disabled={item.disabled}
                                    onClick={() => { setOpen(false); item.onClick(); }}
                                    className={cn(
                                        'flex w-full items-center gap-2.5 rounded-md px-3 py-2 text-left text-sm transition-colors disabled:pointer-events-none disabled:opacity-40',
                                        item.danger ? 'text-danger hover:bg-danger-tint' : 'text-ink hover:bg-admin-surface-alt',
                                    )}
                                >
                                    {Icon && <Icon size={15} aria-hidden="true" />}
                                    {item.label}
                                </button>
                            </li>
                        );
                    })}
                </ul>
            )}
        </div>
    );
}

/** On/off switch with a visible word ("Live" / "Hidden") instead of an unlabeled eye icon. */
export function AdminSwitch({ checked, onChange, onLabel = 'Live', offLabel = 'Hidden', disabled = false, 'aria-label': ariaLabel }) {
    return (
        <button
            type="button"
            role="switch"
            aria-checked={checked}
            aria-label={ariaLabel}
            disabled={disabled}
            onClick={onChange}
            className="inline-flex items-center gap-2 rounded-full py-1 text-sm font-medium text-ink disabled:opacity-50"
        >
            <span className={cn('relative h-5 w-9 shrink-0 rounded-full transition-colors', checked ? 'bg-primary' : 'bg-admin-border')}>
                <span className={cn('absolute top-0.5 size-4 rounded-full bg-white shadow-sm transition-all', checked ? 'left-[1.125rem]' : 'left-0.5')} />
            </span>
            <span className={checked ? 'text-ink' : 'text-admin-muted'}>{checked ? onLabel : offLabel}</span>
        </button>
    );
}
