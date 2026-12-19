import React, { useState } from 'react';
import { X, Truck, Copy, Check, Mail, Trash2, Store, Undo2 } from 'lucide-react';
import { Button } from "@/components/ui/Button";
import type { Order } from "@/types";
import { api } from '@/lib/api';
import { getOrderContact } from '@/lib/orderContact';
import { canFulfillOrder, isOrderPaid } from '@/lib/orderPayment';
import {
  STORE_PICKUP_ADDRESS,
  STORE_PICKUP_LABEL,
  isOrderPickedUp,
  isStorePickup,
} from '@/lib/orderFulfillment';
import { absoluteUrl } from '@/lib/seo/constants';
import { OrderLinePricing } from '@/components/orders/OrderLinePricing';
import { OrderItemVariantInfo } from '@/components/orders/OrderItemVariantInfo';
import { OrderTotalsSummary } from '@/components/orders/OrderTotalsSummary';
import { ScrollArea } from '@/components/ui/ScrollArea';
import { useCartStore } from '@/store/useCartStore';
import { toDisplayImageUrl } from '@/lib/mediaUrl';
import { NacexLabelPreview, NacexShipmentStatusPanel } from './NacexShipmentStatus';
import { OrderReturnPanel } from './OrderReturnPanel';

interface OrderDetailsModalProps {
  order: Order;
  trackingInfo: { number: string; carrier: string };
  onClose: () => void;
  onGenerateLabel: (orderId: string) => void;
  onMarkPickedUp: (order: Order) => void;
  autoloadLabel?: boolean;
  onDelete?: (order: Order) => void;
  isDeleting?: boolean;
  onRefunded?: (order: Order) => void;
}

export const OrderDetailsModal: React.FC<OrderDetailsModalProps> = ({
  order,
  trackingInfo,
  onClose,
  onGenerateLabel,
  onMarkPickedUp,
  autoloadLabel = false,
  onDelete,
  isDeleting = false,
  onRefunded,
}) => {
  const contact = getOrderContact(order);
  const openModal = useCartStore((s) => s.openModal);
  const paymentPending = !canFulfillOrder(order);
  const storePickup = isStorePickup(order);
  const pickedUp = isOrderPickedUp(order);
  const paymentLink = absoluteUrl(`/pagar/${order.order_id}`);
  const [linkCopied, setLinkCopied] = useState(false);
  const [sendingEmail, setSendingEmail] = useState(false);
  const [refunding, setRefunding] = useState(false);
  const alreadyRefunded = String(order.payment_status || '').toLowerCase() === 'refunded';
  const canRefund = isOrderPaid(order) && !alreadyRefunded;
  const hasRedsysRef = Boolean(order.redsys_order?.trim());

  const handleCopyPaymentLink = async () => {
    try {
      await navigator.clipboard.writeText(paymentLink);
      setLinkCopied(true);
      setTimeout(() => setLinkCopied(false), 2000);
    } catch {
      openModal({
        title: 'No se pudo copiar',
        message: paymentLink,
        type: 'warning',
      });
    }
  };

  const handleSendPaymentEmail = async () => {
    const email = contact.email?.trim();
    if (!email) {
      openModal({
        title: 'Sin email',
        message: 'Este pedido no tiene email de cliente para enviar el enlace.',
        type: 'warning',
      });
      return;
    }

    setSendingEmail(true);
    try {
      await api.mail.sendPaymentReminder(order, email, paymentLink);
      openModal({
        title: 'Email enviado',
        message: `Se ha enviado el enlace de pago a ${email}.`,
        type: 'info',
      });
    } catch (err: any) {
      openModal({
        title: 'Error al enviar',
        message: err?.message || 'No se pudo enviar el email. Inténtalo de nuevo.',
        type: 'warning',
      });
    } finally {
      setSendingEmail(false);
    }
  };

  const handleRefund = () => {
    if (!canRefund || refunding) return;
    if (!hasRedsysRef) {
      openModal({
        title: 'Sin referencia Redsys',
        message:
          'Este pedido se cobró antes de guardar la referencia de pasarela. Haz la devolución en Canales Redsys.',
        type: 'warning',
      });
      return;
    }

    const shortId = order.order_id.split('-')[0].toUpperCase();
    const amount = Number(order.total_amount || 0).toFixed(2);
    openModal({
      title: '¿Confirmar devolución?',
      message: `Vas a devolver ${amount}€ del pedido #${shortId} por la pasarela Redsys.\n\nEl dinero volverá al mismo método de pago del cliente. Esta acción no se puede deshacer desde aquí.`,
      type: 'confirm',
      actionLabel: 'Sí, devolver dinero',
      onConfirm: () => {
        void (async () => {
          setRefunding(true);
          try {
            const updated = await api.orders.refund(order.order_id);
            onRefunded?.(updated);
            openModal({
              title: 'Devolución realizada',
              message: `Se ha reembolsado ${amount}€ del pedido #${shortId}.`,
              type: 'info',
            });
          } catch (err: unknown) {
            openModal({
              title: 'Error en la devolución',
              message:
                err instanceof Error
                  ? err.message
                  : 'No se pudo completar la devolución. Revisa Canales o inténtalo de nuevo.',
              type: 'warning',
            });
          } finally {
            setRefunding(false);
          }
        })();
      },
    });
  };

  return (
    <div className="fixed inset-0 z-110 flex items-center justify-center p-6 bg-secondary/80 backdrop-blur-sm">
      <div className="bg-(--bg-main) border border-(--border-main) w-full max-w-4xl max-h-[90vh] min-h-0 rounded-[2.5rem] shadow-2xl shadow-primary/5 flex flex-col overflow-hidden animate-in zoom-in-95 duration-200">
        <header className="p-8 border-b border-(--border-main) flex justify-between items-center bg-(--bg-main)">
          <div>
            <h2 className="text-2xl font-display font-black uppercase tracking-tighter italic text-(--text-main)">
              Detalle del Pedido
            </h2>
            <p className="text-[10px] font-black uppercase tracking-widest text-primary mt-1">#{order.order_id.toUpperCase()}</p>
          </div>
          <button onClick={onClose} className="p-2 hover:bg-primary/10 rounded-full transition-all text-(--text-main)">
            <X className="w-6 h-6" />
          </button>
        </header>

        <ScrollArea className="flex-1 min-h-0" viewportClassName="p-10" trackInset={26}>
          <div className="space-y-12 pb-2">
          {/* Order Info */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-10">
            <div className="space-y-6">
              <h4 className="text-[10px] font-black uppercase tracking-[0.3em] text-primary">Información del Cliente</h4>
              <div className="bg-(--bg-card) p-6 border border-(--border-main) rounded-2xl space-y-3">
                <p className="text-sm font-bold text-(--text-main) uppercase italic">
                  {contact.name || 'Sin nombre'}
                </p>
                <p className="text-xs text-gray-500 font-bold">
                  {contact.email || 'Sin email'}
                </p>
                <p className="text-xs text-gray-500 font-bold">
                  {contact.phone || 'Sin teléfono'}
                </p>
                {!order.customer_id && (
                  <p className="text-[9px] text-primary/80 font-black uppercase tracking-widest mt-2">
                    Compra como invitado
                  </p>
                )}
              </div>
            </div>

            <div className="space-y-6">
              <h4 className="text-[10px] font-black uppercase tracking-[0.3em] text-primary">
                {storePickup
                  ? 'Recogida en tienda'
                  : order.carrier?.toLowerCase().includes('nacex')
                    ? 'Dirección de facturación'
                    : 'Dirección de Envío'}
              </h4>
              <div className="bg-(--bg-card) p-6 border border-(--border-main) rounded-2xl text-xs text-gray-500 font-bold leading-relaxed space-y-1">
                {storePickup ? (
                  <>
                    <p className="text-(--text-main) uppercase">{STORE_PICKUP_LABEL}</p>
                    <p>{STORE_PICKUP_ADDRESS}</p>
                    <p className={`text-[9px] font-black uppercase tracking-widest mt-3 ${pickedUp ? 'text-green-600' : 'text-primary'}`}>
                      {pickedUp
                        ? `Recogido${order.delivery_date ? ` el ${new Date(order.delivery_date).toLocaleString()}` : ''}`
                        : paymentPending
                          ? 'Esperando pago'
                          : 'Pendiente de recogida'}
                    </p>
                    {order.shipping_street && (
                      <div className="mt-4 pt-4 border-t border-(--border-main) space-y-1">
                        <p className="text-[9px] font-black uppercase tracking-widest text-primary mb-2">
                          Dirección de facturación
                        </p>
                        <p className="text-(--text-main) uppercase">{order.shipping_street}</p>
                        {(order.shipping_floor || order.shipping_door) && (
                          <p>Piso {order.shipping_floor} {order.shipping_door} {order.shipping_stair && `Esc. ${order.shipping_stair}`}</p>
                        )}
                        <p>{order.shipping_zip} {order.shipping_city}</p>
                        <p>{order.shipping_province}</p>
                      </div>
                    )}
                  </>
                ) : order.shipping_street ? (
                  <>
                    <p className="text-(--text-main) uppercase">{order.shipping_street}</p>
                    {(order.shipping_floor || order.shipping_door) && (
                      <p>Piso {order.shipping_floor} {order.shipping_door} {order.shipping_stair && `Esc. ${order.shipping_stair}`}</p>
                    )}
                    <p>{order.shipping_zip} {order.shipping_city}</p>
                    <p>{order.shipping_province}</p>
                  </>
                ) : (
                  <p className="italic text-gray-400">Sin dirección de envío detallada</p>
                )}
                
                {order.carrier?.toLowerCase().includes('nacex') && (
                  <div className="mt-6 p-4 bg-primary/5 rounded-2xl border border-primary/20">
                    <h4 className="text-[10px] text-primary font-black uppercase tracking-widest mb-3 flex items-center gap-2">
                      <span className="w-2 h-2 bg-primary rounded-full animate-pulse"></span>
                      Logística Nacex.Shop
                    </h4>
                    <div className="space-y-2 border-t border-primary/10 pt-3">
                      <div className="grid grid-cols-[80px_1fr] gap-2 items-start">
                        <span className="text-[9px] text-gray-400 font-bold uppercase">Punto:</span>
                        <span className="text-[10px] font-black uppercase leading-tight">
                          {order.carrier.includes(':') ? order.carrier.split(':')[1].split('(')[0].trim() : order.carrier}
                        </span>
                      </div>
                      {order.carrier.includes('(') && (
                        <div className="grid grid-cols-[80px_1fr] gap-2 items-start">
                          <span className="text-[9px] text-gray-400 font-bold uppercase">Dirección:</span>
                          <span className="text-[10px] font-medium leading-tight">
                            {order.carrier.split('(')[1]?.replace(')', '').trim()}
                          </span>
                        </div>
                      )}
                      <div className="grid grid-cols-[80px_1fr] gap-2 items-center">
                        <span className="text-[9px] text-gray-400 font-bold uppercase">Estado:</span>
                        <span className={`text-[9px] px-2 py-0.5 rounded-full font-black uppercase w-fit ${
                          order.tracking_number
                            ? 'bg-green-500/20 text-green-600'
                            : paymentPending
                              ? 'bg-orange-500/20 text-orange-600'
                              : 'bg-yellow-500/20 text-yellow-600'
                        }`}>
                          {order.tracking_number
                            ? 'Enviado con Nacex'
                            : paymentPending
                              ? 'Esperando pago'
                              : 'Pendiente de Etiqueta'}
                        </span>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>

          <div className="space-y-6">
            <h4 className="text-[10px] font-black uppercase tracking-[0.3em] text-primary">
              Devoluciones post-venta
            </h4>
            <OrderReturnPanel
              order={order}
              onOrderUpdated={(updated) => onRefunded?.(updated)}
            />
          </div>

          {(canRefund || alreadyRefunded) && (
            <div className="space-y-6">
              <h4 className="text-[10px] font-black uppercase tracking-[0.3em] text-primary">
                Cancelación / reembolso total
              </h4>
              <div className="bg-red-500/5 p-6 border border-red-500/20 rounded-2xl space-y-4">
                {alreadyRefunded ? (
                  <p className="text-xs text-red-600 font-bold uppercase tracking-widest">
                    Pedido reembolsado
                  </p>
                ) : (
                  <>
                    {order.cancel_requested_at && (
                      <p className="text-[9px] font-black uppercase tracking-widest text-yellow-600">
                        El cliente ha solicitado cancelar este pedido (pre-envío)
                      </p>
                    )}
                    <p className="text-xs text-gray-500 font-bold leading-relaxed">
                      Reembolso total del pedido ({Number(order.total_amount || 0).toFixed(2)}€) vía Redsys.
                      Para devoluciones parciales post-venta, usa el panel de arriba tras confirmar recepción.
                    </p>
                    {!hasRedsysRef && (
                      <p className="text-[9px] font-black uppercase tracking-widest text-yellow-600">
                        Sin referencia Redsys: usa Canales para este pedido
                      </p>
                    )}
                    <Button
                      type="button"
                      variant="outline"
                      className="w-full py-4 text-[10px] font-black tracking-widest italic border-red-500/40 text-red-600 hover:bg-red-500 hover:text-white"
                      onClick={handleRefund}
                      disabled={refunding || !hasRedsysRef}
                    >
                      <Undo2 className="w-4 h-4 mr-2" />
                      {refunding ? 'DEVOLVIENDO…' : 'DEVOLVER DINERO TOTAL (REDSYS)'}
                    </Button>
                  </>
                )}
              </div>
            </div>
          )}

          {paymentPending && (
            <div className="space-y-6">
              <h4 className="text-[10px] font-black uppercase tracking-[0.3em] text-primary">
                Recuperar pago pendiente
              </h4>
              <div className="bg-yellow-500/5 p-6 border border-yellow-500/20 rounded-2xl space-y-4">
                <p className="text-xs text-gray-500 font-bold leading-relaxed">
                  El cliente no ha completado el pago. Puedes copiar el enlace o enviárselo por email para que lo termine.
                </p>
                <p className="text-[10px] font-mono text-gray-400 break-all">{paymentLink}</p>
                <div className="flex flex-col sm:flex-row gap-3">
                  <Button
                    type="button"
                    variant="outline"
                    className="flex-1 py-4 text-[10px] font-black tracking-widest italic"
                    onClick={handleCopyPaymentLink}
                  >
                    {linkCopied ? (
                      <>
                        <Check className="w-4 h-4 mr-2" />
                        ENLACE COPIADO
                      </>
                    ) : (
                      <>
                        <Copy className="w-4 h-4 mr-2" />
                        COPIAR ENLACE
                      </>
                    )}
                  </Button>
                  <Button
                    type="button"
                    className="flex-1 py-4 text-[10px] font-black tracking-widest italic"
                    onClick={handleSendPaymentEmail}
                    disabled={sendingEmail || !contact.email}
                    title={!contact.email ? 'Sin email en el pedido' : undefined}
                  >
                    <Mail className="w-4 h-4 mr-2" />
                    {sendingEmail ? 'ENVIANDO…' : 'ENVIAR EMAIL'}
                  </Button>
                </div>
                {!contact.email && (
                  <p className="text-[9px] font-black uppercase tracking-widest text-yellow-600">
                    Sin email: solo puedes copiar el enlace
                  </p>
                )}
              </div>
            </div>
          )}

          {/* Items */}
          <div className="space-y-6">
            <h4 className="text-[10px] font-black uppercase tracking-[0.3em] text-primary">Artículos en el Pedido</h4>
            <div className="bg-(--bg-card) border border-(--border-main) rounded-2xl overflow-hidden">
              {order.items?.map((item, idx) => (
                <div key={idx} className="p-4 flex items-center gap-4 border-b border-(--border-main) last:border-0">
                  <div className="w-12 h-16 bg-secondary/5 rounded-lg overflow-hidden shrink-0 flex items-center justify-center border border-(--border-main)">
                    {item.image_url ? (
                      <img src={toDisplayImageUrl(item.image_url) || item.image_url} alt="" className="w-full h-full object-cover" />
                    ) : (
                      <div className="flex flex-col items-center justify-center p-1 text-center">
                        <img src="/assets/logo/LOGO MELOMEREZCO corona.svg" alt="" className="w-6 h-6 opacity-20" />
                        <span className="text-[6px] font-black opacity-30 mt-1 uppercase tracking-tighter">Sin Foto</span>
                      </div>
                    )}
                  </div>
                  <div className="flex-1">
                    <p className="text-xs font-black uppercase italic text-(--text-main)">{item.name}</p>
                    <OrderItemVariantInfo
                      size={item.size}
                      color={item.color}
                      productName={item.name}
                      quantity={item.quantity}
                    />
                  </div>
                  <OrderLinePricing item={item} showUnitDetail />
                </div>
              ))}
            </div>
            <div className="p-6 border-t border-(--border-main) bg-(--bg-main)/50">
              <OrderTotalsSummary order={order} />
            </div>
          </div>

          {/* Logística */}
          <div className="space-y-6">
            <h4 className="text-[10px] font-black uppercase tracking-[0.3em] text-primary">
              {storePickup ? 'Recogida del cliente' : 'Logística y Seguimiento'}
            </h4>
            {storePickup ? (
              <div className="bg-primary/5 p-8 border border-primary/20 rounded-4xl space-y-4">
                <div className="flex items-start gap-3">
                  <Store className="w-5 h-5 text-primary shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    <p className="text-sm font-black uppercase italic text-(--text-main)">{STORE_PICKUP_LABEL}</p>
                    <p className="text-xs font-bold text-gray-500">{STORE_PICKUP_ADDRESS}</p>
                  </div>
                </div>
                {pickedUp ? (
                  <p className="text-[10px] font-black uppercase tracking-widest text-green-600">
                    El cliente ya ha recogido este pedido
                    {order.delivery_date ? ` el ${new Date(order.delivery_date).toLocaleString()}` : ''}.
                  </p>
                ) : canFulfillOrder(order) ? (
                  <Button
                    className="w-full py-4 text-[10px] font-black tracking-widest italic"
                    onClick={() => onMarkPickedUp(order)}
                  >
                    <Store className="w-4 h-4 mr-2" />
                    MARCAR COMO RECOGIDO
                  </Button>
                ) : (
                  <p className="text-center text-[10px] font-black uppercase tracking-widest text-yellow-600 py-2">
                    La recogida se confirma cuando el pago esté en Redsys
                  </p>
                )}
              </div>
            ) : (
            <div className="bg-primary/5 p-8 border border-primary/20 rounded-4xl space-y-6">
              {order.tracking_number && (
                <div className="space-y-2">
                  <label className="text-[9px] font-black uppercase tracking-widest text-primary">Número de Seguimiento</label>
                  <input 
                    type="text"
                    value={order.tracking_number}
                    disabled
                    className="w-full bg-gray-50 border border-primary/20 rounded-xl px-4 py-3 text-xs font-bold text-gray-400 cursor-not-allowed transition-all"
                  />
                </div>
              )}
              {order.tracking_number && (
                <NacexShipmentStatusPanel
                  key={order.tracking_number}
                  trackingNumber={order.tracking_number}
                />
              )}
              <div className="flex gap-4 pt-2">
                {order.tracking_number ? (
                  <NacexLabelPreview
                    key={`${order.tracking_number}-${autoloadLabel ? 'auto' : 'manual'}`}
                    trackingNumber={order.tracking_number}
                    autoload={autoloadLabel}
                  />
                ) : canFulfillOrder(order) ? (
                  <Button
                    className="flex-1 py-4 text-[10px] font-black tracking-widest italic"
                    onClick={() => onGenerateLabel(order.order_id)}
                  >
                    <Truck className="w-4 h-4 mr-2" />
                    GENERAR ETIQUETA NACEX
                  </Button>
                ) : (
                  <p className="flex-1 text-center text-[10px] font-black uppercase tracking-widest text-yellow-600 py-4">
                    Envío disponible cuando el pago esté confirmado en Redsys
                  </p>
                )}
              </div>
            </div>
            )}
          </div>
          </div>
        </ScrollArea>

        <footer className="p-8 border-t border-(--border-main) flex flex-col-reverse sm:flex-row sm:justify-between sm:items-center gap-3 bg-(--bg-main)">
          {onDelete ? (
            <Button
              type="button"
              variant="outline"
              disabled={isDeleting}
              onClick={() => onDelete(order)}
              className="w-full sm:w-auto font-black tracking-widest text-[10px] rounded-xl py-4 text-red-500 border-red-500/30 hover:bg-red-500/10"
            >
              <Trash2 className="w-4 h-4 mr-2" />
              {isDeleting ? 'ELIMINANDO…' : 'ELIMINAR PEDIDO'}
            </Button>
          ) : (
            <span />
          )}
          <Button variant="outline" onClick={onClose} disabled={isDeleting} className="w-full sm:w-auto px-10 font-black tracking-widest text-[10px] rounded-xl py-4">CERRAR</Button>
        </footer>
      </div>
    </div>
  );
};
