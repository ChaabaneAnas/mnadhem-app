import type { Prisma } from '@mnadhem/database';

type Db = Prisma.TransactionClient;

/** "Émeraude / XL" → "EMERAUDE-XL". Accents dropped; anything not A-Z or 0-9 (Arabic included) is removed. */
export function slugifySku(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/** "T-shirt coton" → "TSH"; a name with no Latin letters → "P". */
export function skuPrefix(name: string): string {
  return slugifySku(name).replace(/[^A-Z]/g, '').slice(0, 3) || 'P';
}

/**
 * What tells variants apart: colour (3 letters) and size, else the variant
 * name, else nothing, and the caller numbers it. "Blanc" + "M" → "BLA-M".
 */
export function variantSkuSuffix(v: { name?: string | null; color?: string | null; size?: string | null }): string {
  const parts = [slugifySku(v.color ?? '').replace(/-/g, '').slice(0, 3), slugifySku(v.size ?? '')].filter(Boolean);
  if (parts.length > 0) return parts.join('-');
  return slugifySku(v.name ?? '').slice(0, 16).replace(/-+$/, '');
}

/**
 * A new product SKU for this store: name prefix and the store's next number,
 * e.g. TSH-0012. The counter only goes up, so a code is never reused; a number
 * the merchant already typed by hand is skipped.
 */
export async function nextProductSku(db: Db, tenantId: string, name: string): Promise<string> {
  const prefix = skuPrefix(name);
  for (;;) {
    const { skuSequence } = await db.tenant.update({
      where: { id: tenantId },
      data: { skuSequence: { increment: 1 } },
      select: { skuSequence: true },
    });
    const sku = `${prefix}-${String(skuSequence).padStart(4, '0')}`;
    const taken = await db.product.findFirst({ where: { tenantId, sku, deletedAt: null }, select: { id: true } });
    if (!taken) return sku;
  }
}

/** Whether a variant SKU is in use anywhere in the store: it is what gets packed and scanned. */
export async function variantSkuTaken(db: Db, tenantId: string, sku: string): Promise<boolean> {
  const hit = await db.variant.findFirst({
    where: { sku, deletedAt: null, product: { tenantId } },
    select: { id: true },
  });
  return hit !== null;
}

/**
 * A new variant SKU: the product SKU plus colour and size (TSH-0012-BLA-M).
 * When those give nothing, or the code is taken, it is numbered instead
 * (TSH-0012-01), so Arabic-only names still get a usable code.
 */
export async function nextVariantSku(
  db: Db,
  tenantId: string,
  productSku: string,
  v: { name?: string | null; color?: string | null; size?: string | null },
): Promise<string> {
  const suffix = variantSkuSuffix(v);
  if (suffix && !(await variantSkuTaken(db, tenantId, `${productSku}-${suffix}`))) return `${productSku}-${suffix}`;
  for (let n = 1; ; n++) {
    const sku = `${productSku}-${String(n).padStart(2, '0')}`;
    if (!(await variantSkuTaken(db, tenantId, sku))) return sku;
  }
}
