/**
 * ₹1,499 for a whole amount, ₹174.50 when there really are paise. (Rounding paise away on screen made rows of a price
 * breakdown fail to add up to their total.)
 */
export function formatPrice(amount) {
    const value = Math.round(Number(amount || 0) * 100) / 100;
    const paise = Number.isInteger(value) ? 0 : 2;
    return new Intl.NumberFormat('en-IN', {
        style: 'currency',
        currency: 'INR',
        minimumFractionDigits: paise,
        maximumFractionDigits: paise,
    }).format(value);
}
export function calculateDiscount(original, current) {
    return Math.round(((original - current) / original) * 100);
}
export function cn(...classes) {
    return classes.filter(Boolean).join(' ');
}

/** Free text an admin typed ("any 3 for ₹1499") shown with Indian digit grouping ("₹1,499"), so prices never look different from the rest of the site. */
export function tidyRupees(text) {
    return String(text ?? '').replace(/₹\s?(\d{4,})/g, (_, digits) => `₹${new Intl.NumberFormat('en-IN').format(Number(digits))}`);
}
