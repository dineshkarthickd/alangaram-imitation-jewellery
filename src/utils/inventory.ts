/**
 * Returns true if a non-archived product has low (but non-zero) inventory.
 */
export function isLowStock(product: { stock?: number | string | null; archived?: boolean }): boolean {
  if (product?.archived) return false;
  const stock = Number(product?.stock);
  return stock > 0 && stock < 3;
}

/**
 * Returns true if a non-archived product is out of stock or has low inventory.
 */
export function needsRestocking(product: { stock?: number | string | null; archived?: boolean }): boolean {
  if (product?.archived) return false;
  const stock = Number(product?.stock);
  return Number.isFinite(stock) && stock < 3;
}
