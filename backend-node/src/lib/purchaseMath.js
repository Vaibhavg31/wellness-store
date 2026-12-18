/**
 * The arithmetic of a stock purchase, in one place so the form's preview, the saved purchase and the tests agree.
 *
 * A purchase is either "by box" (some boxes, each holding N bottles, each box bought at one price) or "by unit" (a number of
 * bottles at a price per bottle). Extra costs for the whole purchase (freight, loading) are spread over every bottle, so the real
 * cost of one bottle is  (goods + extra) / bottles.
 *
 * The cost of the stock on the shelf is a moving average: when new stock arrives at a different price, the average of what is
 * already there and what just came in becomes the cost of one bottle from then on.
 */
const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
const round4 = (n) => Math.round((Number(n) + Number.EPSILON) * 10000) / 10000;

export const LIMITS = { boxes: 100000, unitsPerBox: 100000, quantity: 10000000, money: 100000000 };

function whole(value, label, min, max) {
    const n = Number(value);
    if (String(value ?? '').trim() === '' || !Number.isInteger(n) || n < min || n > max) throw new Error(`${label} must be a whole number from ${min} to ${max}`);
    return n;
}
function amount(value, label, max = LIMITS.money) {
    const n = Number(value);
    if (String(value ?? '').trim() === '' || !Number.isFinite(n) || n < 0 || n > max) throw new Error(`${label} must be an amount of 0 or more`);
    return round2(n);
}

/**
 * @param {object} input  { mode: 'box'|'unit', boxes, unitsPerBox, boxPrice, quantity, unitPrice, extraCost,
 *                          stockBefore, avgBefore, addToStock }
 * @returns {{ quantity:number, goodsCost:number, extraCost:number, totalCost:number, unitCost:number,
 *             stockBefore:number, stockAfter:number, avgBefore:number, avgAfter:number }}
 */
export function purchaseFigures(input) {
    const mode = input.mode === 'unit' ? 'unit' : 'box';
    let quantity;
    let goodsCost;
    let boxes = 1;
    let unitsPerBox = 1;
    let boxPrice = 0;
    if (mode === 'box') {
        boxes = whole(input.boxes, 'Number of boxes', 1, LIMITS.boxes);
        unitsPerBox = whole(input.unitsPerBox, 'Bottles in one box', 1, LIMITS.unitsPerBox);
        boxPrice = amount(input.boxPrice, 'Price of one box');
        quantity = boxes * unitsPerBox;
        goodsCost = round2(boxes * boxPrice);
    } else {
        quantity = whole(input.quantity, 'Number of bottles', 1, LIMITS.quantity);
        goodsCost = round2(quantity * amount(input.unitPrice, 'Price of one bottle'));
    }
    const extraCost = amount(input.extraCost === '' || input.extraCost == null ? 0 : input.extraCost, 'Extra cost');
    const totalCost = round2(goodsCost + extraCost);
    const unitCost = round4(totalCost / quantity);

    const stockBefore = Math.max(0, Number(input.stockBefore) || 0);
    const avgBefore = Math.max(0, Number(input.avgBefore) || 0);
    const add = input.addToStock !== false;
    let avgAfter = avgBefore;
    if (add) {
        // Stock with no known cost is assumed to have cost what the new stock costs, so the first purchase sets the average.
        avgAfter = stockBefore <= 0 || avgBefore <= 0
            ? unitCost
            : round4((stockBefore * avgBefore + quantity * unitCost) / (stockBefore + quantity));
    }
    return { mode, boxes, unitsPerBox, boxPrice, quantity, goodsCost, extraCost, totalCost, unitCost, stockBefore, stockAfter: add ? stockBefore + quantity : stockBefore, avgBefore, avgAfter };
}

/** What one bottle earns at a selling price: rupees and percent of the price (0 when the cost is not known). */
export function marginOf(sellingPrice, unitCost) {
    const price = Number(sellingPrice) || 0;
    const cost = Number(unitCost) || 0;
    if (price <= 0 || cost <= 0) return { profit: 0, percent: 0, known: false };
    return { profit: round2(price - cost), percent: Math.round(((price - cost) / price) * 1000) / 10, known: true };
}
