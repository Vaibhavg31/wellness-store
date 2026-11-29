const PINCODE_API = 'https://api.postalpincode.in/pincode';

/**
 * The city and state for a PIN code. null means the postal service knows no such PIN; false means it could not be asked
 * (down, slow or busy), which says nothing about the PIN itself.
 * @returns {Promise<{ city: string, state: string, district: string } | null | false>}
 */
export async function lookupPincode(pincode) {
    const digits = String(pincode || '').replace(/\D/g, '');
    if (digits.length !== 6) return null;

    try {
        // The public postal service is sometimes very slow; after 6 seconds the shopper just types the city themselves
        // (without a limit the "Looking up city & state…" spinner could spin forever).
        const res = await fetch(`${PINCODE_API}/${digits}`, { signal: AbortSignal.timeout(6000) });
        if (!res.ok) return false;

        const data = await res.json();
        if (!Array.isArray(data) || data[0]?.Status !== 'Success') return null;

        const offices = data[0]?.PostOffice;
        if (!Array.isArray(offices) || offices.length === 0) return null;

        const primary = offices[0];
        return {
            city: primary.District || primary.Block || primary.Name || '',
            state: primary.State || '',
            district: primary.District || '',
        };
    } catch {
        return false;
    }
}

export function isValidPincode(value) {
    return /^\d{6}$/.test(String(value || '').replace(/\D/g, ''));
}
