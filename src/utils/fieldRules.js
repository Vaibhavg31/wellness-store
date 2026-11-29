/**
 * What each kind of field accepts, in one place. A field that takes a name cannot be given digits, a phone number cannot be
 * given letters, a PIN code is six digits, an amount is digits with at most two decimals. The rules apply while typing and
 * to anything pasted, and the same rules are checked again on the server (backend-node/src/lib/validate.js).
 *
 *   <Input kind="phone" ... />   -> digits only, 10 of them (+91 / 0 in front of a pasted number is dropped)
 *
 * `clean(kind, text)` returns the text a field of that kind may hold; `rules[kind]` has the attributes to put on the field.
 */

const LETTERS = /[^\p{L}\p{M}\s.'’-]/gu; // letters (any language), accent/vowel marks, space, dot, apostrophe, hyphen
const PLACE = /[^\p{L}\p{M}\s.'’,()&/-]/gu; // city, state, area: also , ( ) & /
const tidy = (text) => text.replace(/^\s+/, '').replace(/\s{2,}/g, ' ');

/**
 * The 10-digit mobile number in whatever was typed or pasted (a +91 or 0 in front is dropped). While someone is still typing
 * "+91", the plus is kept so the country code can be recognised and taken off, not counted as part of the number.
 */
export function mobileDigits(text) {
    const raw = String(text ?? '').trim();
    const digits = raw.replace(/\D/g, '');
    if (raw.startsWith('+')) {
        if ('91'.startsWith(digits)) return `+${digits}`; // "+", "+9", "+91": the number has not started yet
        if (digits.startsWith('91')) return digits.slice(2, 12);
    }
    if (digits.length > 10 && /^(91|0)/.test(digits)) {
        const rest = digits.startsWith('91') && digits.length >= 12 ? digits.slice(2) : digits.replace(/^0+/, '');
        return rest.slice(0, 10);
    }
    return digits.slice(0, 10);
}

const decimalsOf = (text, places) => {
    const cleaned = text.replace(/[^\d.]/g, '');
    const [whole, ...rest] = cleaned.split('.');
    return rest.length === 0 ? whole : `${whole}.${rest.join('').slice(0, places)}`;
};

export const rules = {
    // People and places
    name: { clean: (t) => tidy(t.replace(LETTERS, '')), maxLength: 100, autoComplete: 'name', hint: 'Letters only' },
    place: { clean: (t) => tidy(t.replace(PLACE, '')), maxLength: 100, hint: 'Letters only' },
    // Numbers typed as text
    // maxLength is generous on purpose: it applies before the cleaning, and a pasted "+91 98765-43210" must arrive whole.
    phone: { clean: (t) => mobileDigits(t), maxLength: 20, inputMode: 'numeric', autoComplete: 'tel-national', hint: '10-digit mobile number' },
    pincode: { clean: (t) => t.replace(/\D/g, '').slice(0, 6), maxLength: 6, inputMode: 'numeric', autoComplete: 'postal-code', hint: '6 digits' },
    otp: { clean: (t) => t.replace(/\D/g, '').slice(0, 6), maxLength: 6, inputMode: 'numeric', autoComplete: 'one-time-code' },
    digits: { clean: (t) => t.replace(/\D/g, ''), inputMode: 'numeric' },
    // Codes the shop types in capitals: coupon codes, SKUs, GST numbers
    code: { clean: (t) => t.toUpperCase().replace(/[^A-Z0-9_-]/g, ''), maxLength: 40 },
    sku: { clean: (t) => t.toUpperCase().replace(/[^A-Z0-9_./-]/g, ''), maxLength: 100 },
    // Contact details
    phoneDisplay: { clean: (t) => t.replace(/[^\d+\s()-]/g, '').replace(/\s{2,}/g, ' '), maxLength: 24, inputMode: 'tel' },
    orderId: { clean: (t) => t.replace(/\s/g, ''), maxLength: 64 },
    handle: { clean: (t) => t.replace(/[^A-Za-z0-9._@]/g, ''), maxLength: 40 },
    link: { clean: (t) => t.replace(/\s/g, ''), maxLength: 2048 },
    email: { clean: (t) => t.replace(/\s/g, ''), maxLength: 254, inputMode: 'email', autoComplete: 'email' },
    // Counts and money typed in a plain box (type="number" boxes get the same rules through the Input component)
    integer: { clean: (t) => t.replace(/\D/g, ''), inputMode: 'numeric' },
    amount: { clean: (t) => decimalsOf(t, 2), inputMode: 'decimal' },
    percent: { clean: (t) => decimalsOf(t, 2), inputMode: 'decimal' },
};

// The same pattern the server uses (backend-node/src/lib/validate.js); a test keeps the two in step.
const EMAIL = /^[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+)*@(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)+(?:[A-Za-z]{2,63}|xn--[A-Za-z0-9-]{2,59})$/;
export const EMAIL_HELP = 'Enter a full email address, like name@gmail.com.';

export function isValidEmail(value) {
    const email = String(value ?? '').trim();
    if (email.length < 6 || email.length > 254 || email.indexOf('@') > 64) return false;
    return EMAIL.test(email);
}

/** The text a field of this kind may hold. Unknown kinds leave the text alone. */
export function clean(kind, text) {
    const rule = rules[kind];
    const value = String(text ?? '');
    return rule ? rule.clean(value) : value;
}

/** A change handler for a plain <input>: `onChange={restrict('phone', (v) => setPhone(v))}`. */
export function restrict(kind, setValue) {
    return (event) => setValue(clean(kind, event.target.value), event);
}

/**
 * Keys a number box must not take. A browser number box lets "e", "+" and "-" through (so "1e5" or "-3" can be typed), and a
 * whole-number box lets a "." through. Returns true when the key should be stopped.
 */
export function blocksNumberKey(event, { integer = false, allowNegative = false } = {}) {
    if (event.ctrlKey || event.metaKey || event.altKey) return false;
    const { key } = event;
    if (key === 'e' || key === 'E' || key === '+') return true;
    if (key === '-' && !allowNegative) return true;
    if ((key === '.' || key === ',') && integer) return true;
    return false;
}

/** Pasted text for a number box: digits (and one dot when decimals are allowed), nothing else. */
export function cleanNumberText(text, { integer = false, allowNegative = false } = {}) {
    let out = String(text ?? '').replace(/[^\d.-]/g, '');
    const negative = allowNegative && out.startsWith('-');
    out = out.replace(/-/g, '');
    if (integer) out = out.replace(/\./g, '');
    else {
        const [whole, ...rest] = out.split('.');
        out = rest.length ? `${whole}.${rest.join('')}` : whole;
    }
    return negative ? `-${out}` : out;
}

/** A number box never keeps a zero in front of another digit: typing 5 after a 0 reads "5", not "05". "0" and "0.5" stay. */
export function trimLeadingZeros(text) {
    return String(text ?? '').replace(/^(-?)0+(?=\d)/, '$1');
}

/**
 * What a typed stepper count becomes: kept between `min` and `max`; an empty box keeps the old number. `overLimit` says the
 * shopper asked for more than there is.
 */
export function typedCount(text, { value, min = 1, max = 99 }) {
    const digits = String(text ?? '').replace(/\D/g, '');
    if (digits === '') return { next: value, overLimit: false };
    const typed = Number(digits);
    return { next: Math.min(max, Math.max(min, typed)), overLimit: typed > max };
}

/**
 * The props that make a field follow its kind: attributes, a cleaning onChange, and for number boxes a key guard, a paste
 * cleaner and "click to replace the number". Spread them AFTER the field's own props:
 * `<input {...props} {...fieldProps({ kind, type }, props)} />`.
 */
export function fieldProps({ kind, type }, props = {}) {
    const rule = kind ? rules[kind] : null;
    const out = {};
    if (rule) {
        if (props.maxLength === undefined && rule.maxLength) out.maxLength = rule.maxLength;
        if (props.inputMode === undefined && rule.inputMode) out.inputMode = rule.inputMode;
        if (props.autoComplete === undefined && rule.autoComplete) out.autoComplete = rule.autoComplete;
        out.onChange = (e) => {
            const next = clean(kind, e.target.value);
            if (next !== e.target.value) e.target.value = next;
            // The browser's own check lets "name@gmail" through; this stops the form with a plain sentence instead.
            if (kind === 'email') e.target.setCustomValidity?.(next && !isValidEmail(next) ? EMAIL_HELP : '');
            props.onChange?.(e);
        };
    }
    if (type === 'number') {
        const cleanOnChange = out.onChange ?? props.onChange;
        out.onChange = (e) => {
            const trimmed = trimLeadingZeros(e.target.value);
            if (trimmed !== e.target.value) e.target.value = trimmed;
            cleanOnChange?.(e);
        };
        // Clicking or tabbing into a number box selects what is there, so typing replaces a 0 instead of adding to it.
        // The second click puts the cursor where it was clicked, as usual.
        out.onFocus = (e) => {
            e.target.dataset.selectOnClick = 'yes';
            e.target.select?.();
            props.onFocus?.(e);
        };
        out.onClick = (e) => {
            if (e.currentTarget.dataset.selectOnClick) {
                delete e.currentTarget.dataset.selectOnClick;
                e.currentTarget.select?.();
            }
            props.onClick?.(e);
        };
        // Money may have paise; without this the browser refuses 99.50 on submit (its default step is whole numbers).
        if (props.step === undefined && (kind === 'amount' || kind === 'percent')) out.step = 'any';
        const integer = kind === 'integer' || kind === 'digits';
        const allowNegative = props.min !== undefined && Number(props.min) < 0;
        out.onKeyDown = (e) => {
            if (blocksNumberKey(e, { integer, allowNegative })) e.preventDefault();
            props.onKeyDown?.(e);
        };
        out.onPaste = (e) => {
            const text = e.clipboardData?.getData('text') ?? '';
            const cleaned = cleanNumberText(text, { integer, allowNegative });
            if (cleaned !== text.trim()) {
                e.preventDefault();
                document.execCommand?.('insertText', false, cleaned);
            }
            props.onPaste?.(e);
        };
        // A number box never scrolls its value with the mouse wheel while it has focus.
        out.onWheel = (e) => {
            if (document.activeElement === e.currentTarget) e.currentTarget.blur();
            props.onWheel?.(e);
        };
    }
    return out;
}
