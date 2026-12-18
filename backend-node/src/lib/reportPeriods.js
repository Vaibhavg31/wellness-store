/**
 * Dates for the reports. The shop works on Indian days (UTC+5:30), whatever the server's clock zone: an order placed at 11:30 pm in
 * India on the 31st belongs to that day and that month, not to the next UTC day.
 */
const IST_MS = 5.5 * 60 * 60 * 1000;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const pad = (n) => String(n).padStart(2, '0');

/** "2026-12-18" in India, `plusDays` from now. */
export function todayInIndia(plusDays = 0) {
    const d = new Date(Date.now() + IST_MS + plusDays * 86400000);
    return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

/** The India date ("YYYY-MM-DD") of a stored time. */
export function indiaDay(value) {
    const d = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(d.getTime())) return '';
    const s = new Date(d.getTime() + IST_MS);
    return `${s.getUTCFullYear()}-${pad(s.getUTCMonth() + 1)}-${pad(s.getUTCDate())}`;
}

const asUtc = (day) => new Date(`${day}T00:00:00Z`);
const fmtDay = (d) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;

/** The first day of the week (Monday) or month a day falls in. */
function startOf(day, group) {
    const d = asUtc(day);
    if (group === 'month') return fmtDay(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1)));
    if (group === 'week') { const back = (d.getUTCDay() + 6) % 7; return fmtDay(new Date(d.getTime() - back * 86400000)); }
    return day;
}

export const GROUPS = ['day', 'week', 'month'];

/** The period an India day belongs to: { key, label }. */
export function periodOf(day, group) {
    const key = startOf(day, group);
    const d = asUtc(key);
    if (group === 'month') return { key, label: `${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}` };
    if (group === 'week') return { key, label: `Week of ${pad(d.getUTCDate())} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}` };
    return { key, label: `${pad(d.getUTCDate())} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}` };
}

/** Every period from one day to another, in order (so quiet days show as zero), at most `max`. */
export function periodsBetween(from, to, group, max = 400) {
    const out = [];
    let cursor = startOf(from, group);
    const end = asUtc(to).getTime();
    while (asUtc(cursor).getTime() <= end && out.length < max) {
        out.push(periodOf(cursor, group));
        const d = asUtc(cursor);
        cursor = group === 'month' ? fmtDay(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1)))
            : fmtDay(new Date(d.getTime() + (group === 'week' ? 7 : 1) * 86400000));
    }
    return out;
}

/**
 * The date range a report covers: the dates asked for, else the current month so far. Returns { from, to, group } with a group that
 * keeps the table readable (a year by days would be 365 rows).
 */
export function reportRange(query = {}) {
    const today = todayInIndia();
    let to = DAY.test(String(query.to || '')) ? String(query.to) : today;
    let from = DAY.test(String(query.from || '')) ? String(query.from) : `${to.slice(0, 7)}-01`;
    if (from > to) [from, to] = [to, from];
    const days = Math.round((asUtc(to) - asUtc(from)) / 86400000) + 1;
    const wanted = GROUPS.includes(query.group) ? query.group : (days <= 45 ? 'day' : days <= 200 ? 'week' : 'month');
    return { from, to, days, group: wanted };
}
