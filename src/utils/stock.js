/** At or below this many units something is "low". The dashboard and the product list use the same number. */
export const LOW_STOCK = 5;

/**
 * What a product actually sells, with its stock: each pack size on its own, or the product itself when it has no sizes.
 * (A product's total hides a sold-out size: 0 of one size plus 40 of another used to look well stocked.)
 */
export function stockLines(product) {
    const variants = product?.variants ?? [];
    if (variants.length === 0) return [{ key: product.id, productId: product.id, title: product.title, size: '', stock: Number(product.stock ?? 0) }];
    return variants.map((v) => ({ key: v.id, productId: product.id, title: product.title, size: v.label, stock: Number(v.stock ?? 0) }));
}

/** The low or sold-out lines of products that are live on the store (hidden drafts are not waiting for stock). Emptiest first. */
export function lowStockLines(products) {
    return (products ?? [])
        .filter((p) => p.isPublished !== false)
        .flatMap(stockLines)
        .filter((line) => line.stock <= LOW_STOCK)
        .sort((a, b) => a.stock - b.stock);
}

export const isLowStock = (product) => product.isPublished !== false && stockLines(product).some((line) => line.stock <= LOW_STOCK);
