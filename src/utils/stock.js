/** The alert level a product has until the shop sets its own: at or below this many units something is "low". */
export const LOW_STOCK = 5;

/** The stock level at or below which this product is flagged. Each product has its own (Admin → Products → Update stock). */
export const alertLevel = (product) => {
    const own = Number(product?.lowStockAlert);
    return product?.lowStockAlert === null || product?.lowStockAlert === undefined || !Number.isFinite(own) ? LOW_STOCK : own;
};

/**
 * What a product actually sells, with its stock: each pack size on its own, or the product itself when it has no sizes.
 * (A product's total hides a sold-out size: 0 of one size plus 40 of another used to look well stocked.)
 * Every line carries its product's own alert level.
 */
export function stockLines(product) {
    const variants = product?.variants ?? [];
    const alert = alertLevel(product);
    if (variants.length === 0) return [{ key: product.id, productId: product.id, title: product.title, size: '', stock: Number(product.stock ?? 0), alert }];
    return variants.map((v) => ({ key: v.id, productId: product.id, title: product.title, size: v.label, stock: Number(v.stock ?? 0), alert }));
}

/** The low or sold-out lines of products that are live on the store (hidden drafts are not waiting for stock). Emptiest first. */
export function lowStockLines(products) {
    return (products ?? [])
        .filter((p) => p.isPublished !== false)
        .flatMap(stockLines)
        .filter((line) => line.stock <= line.alert)
        .sort((a, b) => a.stock - b.stock);
}

export const isLowStock = (product) => product.isPublished !== false && stockLines(product).some((line) => line.stock <= line.alert);
