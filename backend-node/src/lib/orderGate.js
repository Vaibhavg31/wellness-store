/**
 * Placing an order reads (has this coupon been used?) and then writes. Two requests from the same customer arriving
 * together both read "not yet", so a once-per-customer coupon was given twice and a double tap made two orders. These
 * helpers make such requests take turns, and remember which order a checkout already became.
 *
 * Both live in this process's memory: the shop runs as a single server (one ECS task, never two at once). If it is ever
 * run as several servers, move the turn-taking into the database (for example MySQL GET_LOCK).
 */
const queues = new Map(); // key → promise that settles when the last holder lets go

function take(key) {
    const before = queues.get(key) ?? Promise.resolve();
    let letGo;
    const mine = new Promise((resolve) => { letGo = resolve; });
    const tail = before.then(() => mine);
    queues.set(key, tail);
    return before.then(() => () => {
        letGo();
        if (queues.get(key) === tail) queues.delete(key);
    });
}

/** Runs `work` once nobody else holds any of these keys. Keys are taken in one fixed order, so two callers cannot block each other. */
export async function oneAtATime(keys, work) {
    const held = [];
    try {
        for (const key of [...new Set(keys.filter(Boolean))].sort()) held.push(await take(key));
        return await work();
    } finally {
        for (const release of held.reverse()) release();
    }
}

const REMEMBER_MS = 30 * 60 * 1000;
const placed = new Map(); // "customer:ref" → { orderId, fingerprint, until }

/** The id of the order this very checkout already became, or null. */
export function earlierOrderId(key, fingerprint, now = Date.now()) {
    const entry = key ? placed.get(key) : null;
    return entry && entry.until > now && entry.fingerprint === fingerprint ? entry.orderId : null;
}

export function rememberOrder(key, fingerprint, orderId, now = Date.now()) {
    if (!key) return;
    if (placed.size >= 5000) {
        for (const [k, entry] of placed) if (entry.until <= now || placed.size >= 5000) placed.delete(k);
    }
    placed.set(key, { orderId, fingerprint, until: now + REMEMBER_MS });
}
