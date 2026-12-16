import { loadOrder } from '../../_components/load-order';
import { OrderDetails } from '../../_components/order-details';
import { OrderDetailsSheet } from '../../_components/order-details-sheet';

/** An order opened from the list: its details in a side panel over it. */
export default async function OrderPanel({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const order = await loadOrder(id);
  if ('error' in order) return <OrderDetailsSheet error={order.error} />;
  return (
    <OrderDetailsSheet reference={order.reference}>
      <OrderDetails order={order} now={Date.now()} />
    </OrderDetailsSheet>
  );
}
