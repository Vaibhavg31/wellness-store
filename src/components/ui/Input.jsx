import { forwardRef, useId, useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { cn } from '@/utils/formatPrice';
import { fieldProps } from '@/utils/fieldRules';

export const fieldClass = (error) =>
    cn(
        'w-full rounded-md border bg-surface px-4 text-body text-ink placeholder:text-placeholder',
        'transition-[border-color,box-shadow] duration-200',
        'focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/20',
        'disabled:bg-disabled disabled:text-subtle',
        error ? 'border-danger focus:border-danger focus:ring-danger/20' : 'border-line-strong',
    );

export function Field({ id, label, error, hint, children }) {
    return (
        <div className="w-full">
            {label && (
                <label htmlFor={id} className="mb-1.5 block text-small font-medium text-ink">
                    {label}
                </label>
            )}
            {children}
            {hint && !error && <p className="mt-1.5 text-caption text-muted">{hint}</p>}
            {error && (
                <p id={`${id}-error`} className="mt-1.5 text-caption text-danger" role="alert">
                    {error}
                </p>
            )}
        </div>
    );
}

const Input = forwardRef(function Input({ className, label, error, hint, id, type, kind, ...props }, ref) {
    const autoId = useId();
    const inputId = id || autoId;
    const [show, setShow] = useState(false);
    // Number boxes: many forms store Number(e.target.value), so a cleared box became "0" and the next key gave "05"
    // (and a typed "-" was lost). While the box is being edited it shows exactly what was typed; on blur it shows
    // the stored value again.
    const [draft, setDraft] = useState(null);
    const isPassword = type === 'password';
    // kind="name" | "phone" | "pincode" | "integer" | "amount" | "code" ...: what the field accepts (see utils/fieldRules.js).
    const guards = fieldProps({ kind, type }, props);
    const numberProps =
        type === 'number' && 'value' in props
            ? {
                  value: draft ?? props.value ?? '',
                  onChange: (e) => {
                      // The field rules tidy the text first (no letters, no zero in front), then that is what stays on screen.
                      guards.onChange(e);
                      setDraft(e.target.value);
                  },
                  onBlur: (e) => {
                      setDraft(null);
                      props.onBlur?.(e);
                  },
              }
            : null;

    return (
        <Field id={inputId} label={label} error={error} hint={hint}>
            <div className="relative">
                <input
                    ref={ref}
                    id={inputId}
                    type={isPassword && show ? 'text' : type}
                    aria-invalid={error ? true : undefined}
                    aria-describedby={error ? `${inputId}-error` : undefined}
                    className={cn(fieldClass(error), 'h-11', isPassword && 'pr-12', className)}
                    {...props}
                    {...guards}
                    {...numberProps}
                />
                {isPassword && (
                    <button
                        type="button"
                        onClick={() => setShow((v) => !v)}
                        className="absolute right-1 top-1/2 grid size-10 -translate-y-1/2 place-items-center rounded-full text-muted hover:text-ink"
                        aria-label={show ? 'Hide password' : 'Show password'}
                    >
                        {show ? <EyeOff size={18} /> : <Eye size={18} />}
                    </button>
                )}
            </div>
        </Field>
    );
});

export default Input;
