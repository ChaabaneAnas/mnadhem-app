import { getTranslations } from 'next-intl/server';
import { apiRequest } from '@/lib/api';
import { OrdersClient } from './orders-client';

interface ShipmentInfo {
  trackingNumber: string;
  courier: string;
  status: string;
}

interface Order {
  id: string;
  reference: string;
  customerName: string;
  wilaya: string;
  codAmount: string | number;
  status: 'PENDING_FULFILLMENT' | 'PROCESSING' | 'DELIVERED' | 'RETURNED' | 'CANCELLED';
  createdAt: string;
  shipment: ShipmentInfo | null;
}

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
  const [orders, products] = await Promise.all([
    apiRequest<Order[]>('/orders'),
    apiRequest<Product[]>('/products'),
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

  return <OrdersClient orders={orders} variants={variants} />;
}
