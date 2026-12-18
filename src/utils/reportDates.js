/** Quick date ranges for the admin Reports page. Days are India days (UTC+5:30), whatever the browser's own zone is. */
const pad = (n) => String(n).padStart(2, '0');
const fmt = (d) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
/** Today in India (the shop's days), as a UTC-based date so the browser's own zone does not matter. */
const indiaToday = () => new Date(Date.now() + 5.5 * 3600 * 1000);
const addDays = (d, n) => new Date(d.getTime() + n * 86400000);

/** The quick ranges, as { from, to } dates. A week runs Monday to Sunday. */
export function quickRange(key, today = indiaToday()) {
    const y = today.getUTCFullYear();
    const m = today.getUTCMonth();
    if (key === 'today') return { from: fmt(today), to: fmt(today) };
    if (key === 'yesterday') return { from: fmt(addDays(today, -1)), to: fmt(addDays(today, -1)) };
    if (key === 'week') return { from: fmt(addDays(today, -((today.getUTCDay() + 6) % 7))), to: fmt(today) };
    if (key === 'lastWeek') {
        const monday = addDays(today, -((today.getUTCDay() + 6) % 7) - 7);
        return { from: fmt(monday), to: fmt(addDays(monday, 6)) };
    }
    if (key === 'month') return { from: fmt(new Date(Date.UTC(y, m, 1))), to: fmt(today) };
    if (key === 'lastMonth') return { from: fmt(new Date(Date.UTC(y, m - 1, 1))), to: fmt(new Date(Date.UTC(y, m, 0))) };
    if (key === 'last30') return { from: fmt(addDays(today, -29)), to: fmt(today) };
    if (key === 'year') return { from: fmt(new Date(Date.UTC(y, 0, 1))), to: fmt(today) };
    return null;
}
