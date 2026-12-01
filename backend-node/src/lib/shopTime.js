/**
 * The shop works on Indian days. A date picked in the admin ("2026-12-01") runs from midnight to midnight in India
 * (UTC+5:30), whatever the server's own clock zone. Times are stored in the database as UTC.
 */
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const dbTime = (date) => date.toISOString().slice(0, 23).replace('T', ' ');

function parse(value, endOfDay) {
    const text = String(value ?? '').trim();
    const date = new Date(DAY.test(text) ? `${text}T${endOfDay ? '23:59:59.999' : '00:00:00.000'}+05:30` : text);
    return Number.isNaN(date.getTime()) ? null : date;
}

/** The earliest stored time that belongs to the "from" filter. */
export const filterFrom = (value) => { const d = parse(value, false); return d ? dbTime(d) : '1970-01-01 00:00:00'; };
/** The latest stored time that belongs to the "to" filter. */
export const filterTo = (value) => { const d = parse(value, true); return d ? dbTime(d) : '9999-12-31 23:59:59'; };

const INDIA = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

/** "2026-12-01 02:10" in India, for files the shop opens in a spreadsheet ('' when there is no date). */
export function indiaDateTime(value) {
    const date = value ? new Date(value) : null;
    if (!date || Number.isNaN(date.getTime())) return '';
    const part = Object.fromEntries(INDIA.formatToParts(date).map((p) => [p.type, p.value]));
    return `${part.year}-${part.month}-${part.day} ${part.hour}:${part.minute}`;
}
