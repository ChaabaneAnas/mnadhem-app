'use server';

import { revalidatePath } from 'next/cache';
import { apiRequest } from '@/lib/api';

// ── Products ──────────────────────────────────────────────────────────────────

export async function createProduct(formData: FormData) {
  const name = (formData.get('name') as string).trim();
  const sku = (formData.get('sku') as string)?.trim() || undefined;
  const description = (formData.get('description') as string)?.trim() || undefined;
  // Only sent under an office's "All stores", where the form asks for it.
  const storeId = (formData.get('storeId') as string | null) || undefined;
  await apiRequest('/products', { method: 'POST', body: JSON.stringify({ name, sku, description, storeId }) });
  revalidatePath('/inventory');
}

export async function updateProduct(id: string, formData: FormData) {
  const name = (formData.get('name') as string).trim();
  const sku = (formData.get('sku') as string)?.trim() || undefined;
  const description = (formData.get('description') as string)?.trim() || undefined;
  await apiRequest(`/products/${id}`, { method: 'PATCH', body: JSON.stringify({ name, sku, description }) });
  revalidatePath('/inventory');
}

export async function deleteProduct(id: string) {
  await apiRequest(`/products/${id}`, { method: 'DELETE' });
  revalidatePath('/inventory');
}

// ── Variants ──────────────────────────────────────────────────────────────────

export async function createVariant(productId: string, formData: FormData) {
  const name = (formData.get('name') as string).trim();
  const sku = (formData.get('sku') as string)?.trim() || undefined;
  const color = (formData.get('color') as string)?.trim() || undefined;
  const size = (formData.get('size') as string)?.trim() || undefined;
  const price = Number(formData.get('price'));
  const stockPhysical = Number(formData.get('stockPhysical')) || 0;
  await apiRequest(`/products/${productId}/variants`, {
    method: 'POST',
    body: JSON.stringify({ name, sku, color, size, price, stockPhysical }),
  });
  revalidatePath('/inventory');
}

export async function updateVariant(id: string, formData: FormData) {
  const name = (formData.get('name') as string).trim();
  const sku = (formData.get('sku') as string)?.trim() || undefined;
  const color = (formData.get('color') as string)?.trim() || undefined;
  const size = (formData.get('size') as string)?.trim() || undefined;
  const price = Number(formData.get('price'));
  await apiRequest(`/variants/${id}`, {
    method: 'PATCH',
    body: JSON.stringify({ name, sku, color, size, price }),
  });
  revalidatePath('/inventory');
}

export async function deleteVariant(id: string) {
  await apiRequest(`/variants/${id}`, { method: 'DELETE' });
  revalidatePath('/inventory');
}

// ── Stock adjust ──────────────────────────────────────────────────────────────

export async function adjustStock(id: string, formData: FormData) {
  const physicalDelta = Number(formData.get('physicalDelta'));
  await apiRequest(`/variants/${id}/stock`, {
    method: 'PATCH',
    body: JSON.stringify({ physicalDelta }),
  });
  revalidatePath('/inventory');
}

// ── Bulk create ───────────────────────────────────────────────────────────────

export async function bulkCreateProducts(
  rows: {
    name: string;
    sku?: string;
    variantName?: string;
    variantSku?: string;
    price: number;
    stockPhysical: number;
  }[],
  storeId?: string,
) {
  const result = await apiRequest<{
    createdProducts: number;
    createdVariants: number;
    skipped: number;
    total: number;
  }>('/products/bulk-create', { method: 'POST', body: JSON.stringify({ rows, storeId }) });
  revalidatePath('/inventory');
  return result;
}
