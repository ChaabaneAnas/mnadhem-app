import { headers } from 'next/headers';
import { getTranslations } from 'next-intl/server';
import { auth } from '@/auth';
import { apiRequest } from '@/lib/api';
import type { Carrier } from '@/lib/carriers';
import { ORDERS_PAGE } from '@/lib/order-status';
import { reachableWorkspaces } from '@/lib/scopes';
import { OrdersClient } from './orders-client';
import type { Order, OrderCount } from './_components/types';

interface Variant {
  id: string;
  name: string;
  sku: string | null;
  /** Prisma `Decimal`, which serialises to a JSON string — see `codAmount`. */
  price: string | number;
  stockAvailable: number;
  productId: string;
}

interface Product {
  id: string;
  name: string;
  variants: Variant[];
  tenant: { id: string; name: string };
}

export async function generateMetadata() {
  const t = await getTranslations('nav');
  return { title: t('orders') };
}

/**
 * Loads the active queue whole and the newest finished orders; older finished
 * orders load on demand. With ?q= (the top bar's "Find an order") it loads the
 * newest matches across every status instead, searched on the server.
 */
export default async function OrdersPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const [{ q }, session] = await Promise.all([searchParams, auth()]);
  const query = q?.trim() ?? '';
  const user = session?.user;
  // An office on "All stores" sees whose order is whose; anyone else sees one store.
  const showStore = user?.activeWorkspaceKind === 'FULFILLMENT' && !user.activeStoreId;
  const [active, finished, counts, products, carriers, workspaces] = await Promise.all([
    query
      ? apiRequest<Order[]>(`/orders?${new URLSearchParams({ view: 'all', q: query, limit: String(ORDERS_PAGE) })}`)
      : apiRequest<Order[]>('/orders?view=active'),
    query ? Promise.resolve([]) : apiRequest<Order[]>(`/orders?view=finished&limit=${ORDERS_PAGE}`),
    apiRequest<OrderCount[]>('/orders/counts'),
    apiRequest<Product[]>('/products'),
    apiRequest<Carrier[]>('/couriers'),
    showStore && user ? reachableWorkspaces(user.id) : Promise.resolve([]),
  ]);

  const variants = products.flatMap((p) =>
    p.variants.map((v) => ({
      id: v.id,
      name: v.name,
      sku: v.sku,
      // Normalised here, once, so every consumer downstream really does get
      // the `number` that `PickerVariant` promises.
      price: Number(v.price),
      stockAvailable: v.stockAvailable,
      productName: showStore ? `${p.tenant.name} · ${p.name}` : p.name,
      storeId: p.tenant.id,
    })),
  );
  const stores = (workspaces.find((w) => w.id === user?.activeWorkspaceId)?.stores ?? [])
    .slice()
    .sort((a, b) => a.name.localeCompare(b.name));

  return (
    <OrdersClient
      active={active}
      finished={finished}
      counts={counts}
      searching={query !== ''}
      variants={variants}
      carriers={carriers}
      stores={stores}
      now={Date.now()}
      phone={/Mobi/.test((await headers()).get('user-agent') ?? '')}
    />
  );
}
