import { isUsableWhatsAppNumber, whatsappDigits } from '@/utils/whatsapp';

/**
 * The number customers can call: the "Phone number" saved in Admin → Content → Store details, or the WhatsApp number when
 * no separate one is saved. Returns { display, href } or null when there is no real number (the all-zero placeholder never counts).
 */
export function callNumber(contact) {
    const shown = String(contact?.phone ?? '').trim() || (isUsableWhatsAppNumber(contact?.whatsappNumber) ? String(contact?.whatsappDisplay ?? '').trim() : '');
    const digits = whatsappDigits(shown);
    if (!isUsableWhatsAppNumber(digits)) return null;
    // A bare 10-digit Indian mobile gets +91 so the dialler works from anywhere.
    return { display: shown, href: `tel:+${digits.length === 10 ? `91${digits}` : digits}` };
}

/** The shop address as lines (one per line the admin typed), or [] when none is saved. */
export function addressLines(contact) {
    return String(contact?.address ?? '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
}

/** A Google Maps search for the shop address (opens the Maps app on a phone). */
export function mapsHref(contact) {
    const lines = addressLines(contact);
    return lines.length ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(lines.join(', '))}` : '';
}
