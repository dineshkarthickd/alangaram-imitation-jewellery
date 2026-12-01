/**
 * Returns true if a product has low (but non-zero) inventory.
 */
export function isLowStock(product: { stock?: number | string | null }): boolean {
  const stock = Number(product?.stock);
  return stock > 0 && stock < 3;
}
