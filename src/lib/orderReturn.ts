import { isOrderPaid } from './orderPayment.js';
import type { Order, OrderItem, ReturnRequest, ReturnRequestItem } from '../types/index.js';

export const RETURN_WINDOW_DAYS = 14;

export const RETURN_REASON_LABELS: Record<string, string> = {
  size: 'Talla incorrecta / no me sirve',
  dislike: 'No me gusta / no es lo esperado',
  defect: 'Producto defectuoso',
  other: 'Otro motivo',
};

export const ACTIVE_RETURN_STATUSES = [
  'requested',
  'approved',
  'label_ready',
  'in_transit',
  'received',
] as const;

type ReturnOrderFields = {
  order_status?: Order['order_status'] | string | null;
  payment_status?: Order['payment_status'] | string | null;
  delivery_date?: string | null;
  shipped_date?: string | null;
  order_date?: string | null;
};

/** Fecha de referencia del plazo: entrega → envío → fecha de pedido. */
export function getReturnWindowStart(order: ReturnOrderFields): Date | null {
  const raw = order.delivery_date || order.shipped_date || order.order_date || null;
  if (!raw) return null;
  const ms = Date.parse(raw);
  return Number.isFinite(ms) ? new Date(ms) : null;
}

export function isWithinReturnWindow(order: ReturnOrderFields, now = new Date()): boolean {
  const start = getReturnWindowStart(order);
  if (!start) return false;
  const deadline = new Date(start);
  deadline.setDate(deadline.getDate() + RETURN_WINDOW_DAYS);
  return now.getTime() <= deadline.getTime();
}

/** Pedido enviado/entregado, pagado, dentro de 14 días → puede solicitar devolución. */
export function canCustomerRequestReturn(
  order: ReturnOrderFields,
  activeReturn?: Pick<ReturnRequest, 'status'> | null,
): boolean {
  if (
    !isOrderPaid({
      order_status: order.order_status as Order['order_status'] | undefined,
      payment_status: order.payment_status as Order['payment_status'] | undefined,
    })
  ) {
    return false;
  }
  const payment = String(order.payment_status || '').toLowerCase();
  if (payment === 'refunded') return false;
  if (order.order_status === 'Cancelled') return false;
  if (order.order_status !== 'Shipped' && order.order_status !== 'Delivered') return false;
  if (!isWithinReturnWindow(order)) return false;
  if (activeReturn && ACTIVE_RETURN_STATUSES.includes(activeReturn.status as (typeof ACTIVE_RETURN_STATUSES)[number])) {
    return false;
  }
  return true;
}

export function hasOpenReturnRequest(returns: Pick<ReturnRequest, 'status'>[] | null | undefined): boolean {
  return (returns || []).some((r) =>
    ACTIVE_RETURN_STATUSES.includes(r.status as (typeof ACTIVE_RETURN_STATUSES)[number]),
  );
}

export function computeReturnRefundAmount(items: Pick<ReturnRequestItem, 'quantity' | 'unit_price'>[]): number {
  const total = items.reduce((sum, item) => {
    const qty = Number(item.quantity) || 0;
    const price = Number(item.unit_price) || 0;
    return sum + qty * price;
  }, 0);
  return Math.round(total * 100) / 100;
}

export function orderItemKey(item: Pick<OrderItem, 'product_id' | 'variant_id' | 'size' | 'color'>): string {
  return [
    item.product_id || '',
    item.variant_id ?? '',
    (item.size || '').trim().toUpperCase(),
    (item.color || '').trim().toLowerCase(),
  ].join('|');
}

export type ReturnItemInput = {
  product_id?: string;
  variant_id?: number | null;
  name?: string;
  size?: string;
  color?: string;
  quantity: number;
  unit_price?: number;
  image_url?: string;
};

/** Valida líneas pedidas frente al pedido y normaliza precios/nombres. */
export function validateReturnItems(
  order: Order,
  requested: ReturnItemInput[],
): { ok: true; items: ReturnRequestItem[] } | { ok: false; error: string } {
  if (!Array.isArray(requested) || requested.length === 0) {
    return { ok: false, error: 'Selecciona al menos un artículo para devolver' };
  }

  const orderItems = order.items || [];
  if (!orderItems.length) {
    return { ok: false, error: 'El pedido no tiene líneas' };
  }

  const byKey = new Map<string, OrderItem>();
  for (const item of orderItems) {
    byKey.set(orderItemKey(item), item);
  }

  const normalized: ReturnRequestItem[] = [];

  for (const req of requested) {
    const qty = Math.floor(Number(req.quantity));
    if (!Number.isFinite(qty) || qty < 1) {
      return { ok: false, error: 'Cantidad inválida en un artículo' };
    }

    const key = orderItemKey({
      product_id: req.product_id || '',
      variant_id: req.variant_id ?? undefined,
      size: req.size,
      color: req.color,
    });
    const match = byKey.get(key);
    if (!match) {
      return { ok: false, error: 'Uno de los artículos no pertenece a este pedido' };
    }
    if (qty > Number(match.quantity || 0)) {
      return {
        ok: false,
        error: `No puedes devolver más de ${match.quantity} ud. de ${match.name}`,
      };
    }

    normalized.push({
      product_id: match.product_id,
      variant_id: match.variant_id ?? null,
      name: match.name,
      size: match.size ?? null,
      color: match.color ?? null,
      quantity: qty,
      unit_price: Number(match.price) || 0,
      image_url: match.image_url ?? null,
    });
  }

  return { ok: true, items: normalized };
}

export function returnStatusLabel(status: string): string {
  switch (status) {
    case 'requested':
      return 'Solicitada';
    case 'approved':
      return 'Aprobada';
    case 'rejected':
      return 'Rechazada';
    case 'label_ready':
      return 'Etiqueta lista';
    case 'in_transit':
      return 'En tránsito';
    case 'received':
      return 'Recibida';
    case 'refunded':
      return 'Reembolsada';
    case 'cancelled':
      return 'Cancelada';
    default:
      return status;
  }
}
