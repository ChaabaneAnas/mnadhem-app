import { getTranslations } from 'next-intl/server';
import { apiRequest } from '@/lib/api';
import type { Carrier } from '@/lib/carriers';
import { OrdersClient } from './orders-client';
import type { Order } from './_components/types';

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
}

export async function generateMetadata() {
  const t = await getTranslations('nav');
  return { title: t('orders') };
}

export default async function OrdersPage() {
  const [orders, products, carriers] = await Promise.all([
    apiRequest<Order[]>('/orders'),
    apiRequest<Product[]>('/products'),
    apiRequest<Carrier[]>('/couriers'),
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
      productName: p.name,
    })),
  );

  return <OrdersClient orders={orders} variants={variants} carriers={carriers} />;
}
