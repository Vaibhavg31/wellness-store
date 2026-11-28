/**
 * Money rules for the offer pages. Kept free of any database access so they can be tested on their own, and mirrored
 * in the storefront (src/utils/pricing.js) so the bag shows exactly what checkout will charge.
 */

export const round2 = (n) => Math.round(Number(n) * 100) / 100;

/** "Buy 1 Get 1 Free": two units are bought as a pair, each priced at half, so a pair costs one unit's price. */
export function bogoUnitPrice(listPrice) {
    return round2(Number(listPrice) / 2);
}

/**
 * "Pick any N for one price": the box costs `boxPrice`, or the plain total when that is lower (a box must never cost more
 * than buying the same things one by one). The saving is spread over the lines in proportion to their prices, in whole
 * rupees (paise made the lines on screen fail to add up to the total), and the last line takes the difference, so the
 * lines always add up to exactly the box price. Returns each line's unit price.
 */
export function mixUnitPrices(listPrices, boxPrice) {
    const total = round2(listPrices.reduce((sum, p) => sum + Number(p), 0));
    if (total <= 0) return listPrices.map(() => 0);
    const target = Math.min(total, Number(boxPrice));
    const units = [];
    let allocated = 0;
    listPrices.forEach((price, i) => {
        const unit = i === listPrices.length - 1 ? round2(target - allocated) : Math.round((Number(price) * target) / total);
        allocated = round2(allocated + unit);
        units.push(unit);
    });
    return units;
}

/**
 * A bundle's price shared over its products ({ price, quantity }), in whole rupees per unit. One line (a single-unit one
 * when there is one) takes the difference, so quantity x unit price over the lines is exactly the bundle price.
 */
export function bundleUnitPrices(lines, bundlePrice) {
    const total = round2(lines.reduce((sum, l) => sum + Number(l.price) * Number(l.quantity), 0));
    if (total <= 0) return lines.map(() => 0);
    let rest = -1;
    lines.forEach((l, i) => { if (Number(l.quantity) === 1) rest = i; });
    if (rest < 0) rest = lines.length - 1;
    const units = lines.map((l) => Math.round((Number(l.price) * Number(bundlePrice)) / total));
    const others = lines.reduce((sum, l, i) => (i === rest ? sum : sum + units[i] * Number(l.quantity)), 0);
    units[rest] = round2((Number(bundlePrice) - others) / Number(lines[rest].quantity));
    return units;
}

/**
 * A Pick & Mix box for one shopper. Everyone pays the box price (or the plain total when that is lower). A Chikit Club member
 * pays whichever is lower for them: the box price, or the Club prices of the same products bought one by one. An offer and a
 * Club price never add up on one line, so a member is never worse off for opening the Club or for choosing the box.
 * `memberPrices[i]` is that product's Club price, or null/0 when it has none. Returns the unit price of each line and which
 * way it was priced. Mirrored in the storefront (src/utils/pricing.js); the server's answer is the one charged.
 */
export function mixBoxPricing(listPrices, memberPrices, boxPrice, isMember) {
    const units = mixUnitPrices(listPrices, boxPrice);
    const boxTotal = round2(units.reduce((sum, p) => sum + p, 0));
    if (!isMember) return { units, byClub: false, boxTotal, clubTotal: null };
    const clubUnits = listPrices.map((list, i) => {
        const member = Number(memberPrices?.[i]) || 0;
        return member > 0 && member < Number(list) ? member : Number(list);
    });
    const clubTotal = round2(clubUnits.reduce((sum, p) => sum + p, 0));
    return clubTotal < boxTotal ? { units: clubUnits, byClub: true, boxTotal, clubTotal } : { units, byClub: false, boxTotal, clubTotal };
}
