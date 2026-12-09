import { isOrderPaid } from './orderPayment.js';
import { isOrderPickedUp, isStorePickup } from './orderFulfillment.js';

type CancelOrderFields = {
  order_status?: string | null;
  payment_status?: string | null;
  tracking_number?: string | null;
  carrier?: string | null;
  cancel_requested_at?: string | null;
  redsys_order?: string | null;
};

/** Pedido pagado, aún no enviado/recogido → el cliente puede pedir cancelación fácil. */
export function canCustomerRequestCancel(order: CancelOrderFields): boolean {
  if (!isOrderPaid(order)) return false;
  const payment = String(order.payment_status || '').toLowerCase();
  if (payment === 'refunded') return false;
  if (order.order_status === 'Cancelled') return false;
  if (order.order_status === 'Shipped' || order.order_status === 'Delivered') return false;
  if (order.tracking_number?.trim()) return false;
  if (isOrderPickedUp(order)) return false;
  // Recogida en tienda pagada pero no recogida: sí se puede cancelar
  if (isStorePickup(order) && order.order_status === 'Delivered') return false;
  return true;
}

export function hasCancelRequestPending(order: CancelOrderFields): boolean {
  return Boolean(order.cancel_requested_at) && canCustomerRequestCancel(order);
}
