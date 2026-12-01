/**
 * One name per checkout, sent with the order. The same bag, address and total keep the same name (also after a refresh),
 * so a retry after a lost answer returns the order already made instead of a second one. Anything else gets a new name.
 */
const KEY = 'chikit-checkout-ref';
let inMemory = null; // when the browser blocks storage

function read() {
    try { return JSON.parse(sessionStorage.getItem(KEY) || 'null') ?? inMemory; }
    catch { return inMemory; }
}

export function checkoutRefFor(signature) {
    const saved = read();
    if (saved?.signature === signature) return saved.ref;
    // Not crypto.randomUUID: it is missing on plain http pages, and this only has to differ between one customer's checkouts.
    const ref = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
    inMemory = { signature, ref };
    try { sessionStorage.setItem(KEY, JSON.stringify(inMemory)); } catch { /* storage blocked */ }
    return ref;
}

export function forgetCheckoutRef() {
    inMemory = null;
    try { sessionStorage.removeItem(KEY); } catch { /* storage blocked */ }
}
