import React, { useCallback, useEffect, useState } from 'react';
import { Check, Loader2, PackageCheck, ThumbsDown, ThumbsUp, Undo2 } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { api } from '@/lib/api';
import type { Order, ReturnRequest } from '@/types';
import {
  RETURN_REASON_LABELS,
  computeReturnRefundAmount,
  returnStatusLabel,
} from '@/lib/orderReturn';
import { useCartStore } from '@/store/useCartStore';

interface OrderReturnPanelProps {
  order: Order;
  onOrderUpdated?: (order: Order) => void;
}

export const OrderReturnPanel: React.FC<OrderReturnPanelProps> = ({ order, onOrderUpdated }) => {
  const openModal = useCartStore((s) => s.openModal);
  const [returns, setReturns] = useState<ReturnRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notes, setNotes] = useState<Record<string, string>>({});

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      const list = await api.returns.listForOrder(order.order_id);
      setReturns(list);
    } catch (err) {
      console.error('[OrderReturnPanel]', err);
      setReturns([]);
    } finally {
      setLoading(false);
    }
  }, [order.order_id]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const run = async (returnId: string, fn: () => Promise<void>) => {
    setBusyId(returnId);
    try {
      await fn();
      await reload();
    } catch (err) {
      openModal({
        title: 'Error',
        message: err instanceof Error ? err.message : 'No se pudo completar la acción',
        type: 'warning',
      });
    } finally {
      setBusyId(null);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center gap-2 text-xs text-gray-500 font-bold uppercase tracking-widest">
        <Loader2 className="w-4 h-4 animate-spin" />
        Cargando devoluciones…
      </div>
    );
  }

  if (!returns.length) {
    return (
      <p className="text-xs text-gray-500 font-bold leading-relaxed">
        No hay solicitudes de devolución post-venta para este pedido.
      </p>
    );
  }

  return (
    <div className="space-y-6">
      {returns.map((ret) => {
        const amount = Number(ret.refund_amount) || computeReturnRefundAmount(ret.items || []);
        const busy = busyId === ret.id;
        const note = notes[ret.id] ?? ret.admin_notes ?? '';

        return (
          <div
            key={ret.id}
            className="bg-(--bg-card) p-6 border border-(--border-main) rounded-2xl space-y-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-[10px] font-black uppercase tracking-widest text-primary">
                {returnStatusLabel(ret.status)}
              </p>
              <p className="text-[10px] font-bold text-gray-400 uppercase tracking-widest">
                {amount.toFixed(2)} €
              </p>
            </div>

            <p className="text-xs text-gray-500 font-bold">
              Motivo:{' '}
              <span className="text-(--text-main)">
                {RETURN_REASON_LABELS[ret.reason] || ret.reason}
              </span>
            </p>
            {ret.customer_notes && (
              <p className="text-xs text-gray-500 italic">«{ret.customer_notes}»</p>
            )}

            <ul className="space-y-2">
              {(ret.items || []).map((item, idx) => (
                <li
                  key={idx}
                  className="text-[11px] font-bold uppercase tracking-tight flex justify-between gap-4"
                >
                  <span>
                    {item.quantity}× {item.name}
                    {(item.size || item.color) && (
                      <span className="text-gray-400">
                        {' '}
                        ({[item.size, item.color].filter(Boolean).join(' · ')})
                      </span>
                    )}
                  </span>
                  <span>{(Number(item.unit_price) * Number(item.quantity)).toFixed(2)} €</span>
                </li>
              ))}
            </ul>

            {ret.nacex_tracking && (
              <p className="text-[10px] font-black uppercase tracking-widest text-gray-400">
                Tracking devolución: {ret.nacex_tracking}
              </p>
            )}
            {ret.dropoff_point && (
              <p className="text-[10px] text-gray-500 font-medium">
                Punto: {ret.dropoff_point.name} — {ret.dropoff_point.address}
              </p>
            )}

            {(ret.status === 'requested' ||
              ret.status === 'approved' ||
              ret.status === 'label_ready' ||
              ret.status === 'in_transit') && (
              <textarea
                value={note}
                onChange={(e) => setNotes((prev) => ({ ...prev, [ret.id]: e.target.value }))}
                placeholder="Nota interna / mensaje al cliente"
                rows={2}
                className="w-full text-xs border border-(--border-main) bg-(--bg-main) rounded-xl px-3 py-2"
              />
            )}

            <div className="flex flex-col sm:flex-row gap-2">
              {ret.status === 'requested' && (
                <>
                  <Button
                    type="button"
                    className="flex-1 py-3 text-[10px] font-black tracking-widest"
                    disabled={busy}
                    onClick={() =>
                      void run(ret.id, async () => {
                        await api.returns.approve(order.order_id, ret.id, note);
                        openModal({
                          title: 'Devolución aprobada',
                          message: 'Se ha avisado al cliente para generar la etiqueta Nacex.',
                          type: 'info',
                        });
                      })
                    }
                  >
                    <ThumbsUp className="w-4 h-4 mr-2" />
                    Aprobar
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    className="flex-1 py-3 text-[10px] font-black tracking-widest"
                    disabled={busy}
                    onClick={() =>
                      void run(ret.id, async () => {
                        await api.returns.reject(
                          order.order_id,
                          ret.id,
                          note || 'Solicitud rechazada',
                        );
                        openModal({
                          title: 'Devolución rechazada',
                          message: 'Se ha avisado al cliente.',
                          type: 'info',
                        });
                      })
                    }
                  >
                    <ThumbsDown className="w-4 h-4 mr-2" />
                    Rechazar
                  </Button>
                </>
              )}

              {(ret.status === 'approved' ||
                ret.status === 'label_ready' ||
                ret.status === 'in_transit') && (
                <Button
                  type="button"
                  className="flex-1 py-3 text-[10px] font-black tracking-widest"
                  disabled={busy}
                  onClick={() =>
                    void run(ret.id, async () => {
                      await api.returns.markReceived(ret.id, note);
                      openModal({
                        title: 'Paquete recibido',
                        message:
                          'Ya puedes usar el botón de reembolso de esta devolución cuando quieras devolver el dinero.',
                        type: 'info',
                      });
                    })
                  }
                >
                  <PackageCheck className="w-4 h-4 mr-2" />
                  Confirmar recepción
                </Button>
              )}

              {ret.status === 'received' && (
                <Button
                  type="button"
                  className="flex-1 py-3 text-[10px] font-black tracking-widest border-red-500/40 text-red-600 hover:bg-red-500 hover:text-white"
                  variant="outline"
                  disabled={busy}
                  onClick={() => {
                    openModal({
                      title: '¿Reembolsar devolución?',
                      message: `Vas a reembolsar ${amount.toFixed(2)}€ vía Redsys por los artículos recibidos. Se restaurará el stock.`,
                      type: 'confirm',
                      actionLabel: 'Sí, reembolsar',
                      onConfirm: () => {
                        void run(ret.id, async () => {
                          const result = await api.returns.refund(ret.id, amount);
                          onOrderUpdated?.(result.order);
                          openModal({
                            title: 'Reembolso realizado',
                            message: `Se han devuelto ${amount.toFixed(2)}€ al cliente.`,
                            type: 'info',
                          });
                        });
                      },
                    });
                  }}
                >
                  <Undo2 className="w-4 h-4 mr-2" />
                  Reembolsar {amount.toFixed(2)} €
                </Button>
              )}

              {ret.status === 'refunded' && (
                <p className="text-[10px] font-black uppercase tracking-widest text-green-600 flex items-center gap-2">
                  <Check className="w-4 h-4" />
                  Reembolsada
                  {ret.refunded_at
                    ? ` · ${new Date(ret.refunded_at).toLocaleString()}`
                    : ''}
                </p>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
};
