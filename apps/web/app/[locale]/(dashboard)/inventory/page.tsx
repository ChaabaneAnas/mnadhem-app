import { getTranslations } from 'next-intl/server';
import { auth } from '@/auth';
import { apiRequest } from '@/lib/api';
import { InventoryClient } from './inventory-client';

interface Variant {
  id: string;
  name: string;
  sku: string | null;
  price: number;
  stockPhysical: number;
  stockReserved: number;
  stockAvailable: number;
}

interface Product {
  id: string;
  name: string;
  sku: string | null;
  description: string | null;
  variants: Variant[];
  tenant: { id: string; name: string };
}

interface Tenant {
  id: string;
  storeType: 'MANUAL' | 'SHOPIFY' | 'WOOCOMMERCE';
}

export async function generateMetadata() {
  const t = await getTranslations('nav');
  return { title: t('inventory') };
}

export default async function InventoryPage() {
  const session = await auth();
  // Under "All stores" there is no single store type; sync warnings are per store.
  const activeStoreId = session?.user?.activeStoreId;

  const [products, tenants] = await Promise.all([
    apiRequest<Product[]>('/products'),
    apiRequest<Tenant[]>('/tenants/my'),
  ]);

  const storeType =
    tenants.find((t) => t.id === activeStoreId)?.storeType ?? 'MANUAL';

  // An office on "All stores" picks the store for new products, and rows name theirs.
  const allStores = session?.user?.activeWorkspaceKind === 'FULFILLMENT' && !activeStoreId;
  const stores = allStores
    ? (await apiRequest<{ id: string; name: string; archivedAt: string | null }[]>('/stores'))
        .filter((s) => !s.archivedAt)
        .map(({ id, name }) => ({ id, name }))
    : [];

  return <InventoryClient products={products} storeType={storeType} stores={stores} />;
}
