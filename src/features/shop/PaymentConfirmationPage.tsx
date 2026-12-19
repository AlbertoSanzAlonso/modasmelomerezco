import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Clock, CreditCard, ShoppingBag, Undo2, User } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { useAuthStore } from '@/store/useAuthStore';
import { useCartStore } from '@/store/useCartStore';
import { api } from '@/lib/api';
import { canCustomerRequestCancel, hasCancelRequestPending } from '@/lib/orderCancel';
import { formatCarrierLabel, isStorePickup } from '@/lib/orderFulfillment';
import {
  clearPendingPaymentOrder,
  getLastPaymentConfirmation,
  getPendingPaymentOrder,
  saveLastPaymentConfirmation,
  savePendingPaymentOrder,
  type PaymentConfirmationResult,
} from '@/lib/redsys';
import { GoogleCustomerReviewsOptIn } from './components/GoogleCustomerReviewsOptIn';
import {
  consumeGoogleCustomerReviewsPending,
  type GoogleCustomerReviewsPending,
} from '@/lib/googleCustomerReviews';
import { OrderItemVariantInfo } from '@/components/orders/OrderItemVariantInfo';
import { toDisplayImageUrl } from '@/lib/mediaUrl';

type ConfirmationState = {
  result: PaymentConfirmationResult | null;
  orderId: string | null;
  fromUrl: boolean;
};

function parsePaymentParam(raw: string | null): PaymentConfirmationResult | null {
  if (raw === 'success') return 'success';
  if (raw === 'pending' || raw === 'error') return 'pending';
  return null;
}

/**
 * Página pública tras el retorno de Redsys (vía /api/redsys/[return-ok|return-ko]).
 * Funciona para clientes con cuenta e invitados.
 */
const PaymentConfirmationPage = () => {
  const [searchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const clearCart = useCartStore((s) => s.clearCart);
  const openModal = useCartStore((s) => s.openModal);
  const { isAuthenticated, user } = useAuthStore();
  const handled = useRef(false);
  const [canceling, setCanceling] = useState(false);
  const [cancelRequestedLocal, setCancelRequestedLocal] = useState(false);

  const [confirmation] = useState<ConfirmationState>(() => {
    const urlResult = parsePaymentParam(searchParams.get('payment'));
    const urlOrderId = searchParams.get('order')?.trim() || null;

    if (urlResult) {
      return {
        result: urlResult,
        orderId: urlOrderId || getPendingPaymentOrder(),
        fromUrl: true,
      };
    }

    const stored = getLastPaymentConfirmation();
    if (stored) {
      return {
        result: stored.result,
        orderId: stored.orderId || (stored.result === 'pending' ? getPendingPaymentOrder() : null),
        fromUrl: false,
      };
    }

    return { result: null, orderId: null, fromUrl: false };
  });

  const [reviewOptIn] = useState<GoogleCustomerReviewsPending | null>(() => {
    if (confirmation.result === 'success' && confirmation.fromUrl) {
      return consumeGoogleCustomerReviewsPending(confirmation.orderId);
    }
    return null;
  });

  const { result, orderId } = confirmation;

  const { data: order } = useQuery({
    queryKey: ['order-confirmation', orderId],
    queryFn: () => api.orders.getById(orderId!),
    enabled: Boolean(result === 'success' && orderId),
    staleTime: 30_000,
  });

  useEffect(() => {
    if (handled.current) return;
    if (!confirmation.result || !confirmation.fromUrl) return;
    handled.current = true;

    saveLastPaymentConfirmation({
      result: confirmation.result,
      orderId: confirmation.orderId,
    });

    if (confirmation.result === 'success') {
      clearPendingPaymentOrder();
      clearCart();
    } else if (confirmation.orderId) {
      savePendingPaymentOrder(confirmation.orderId);
    }

    queryClient.invalidateQueries({ queryKey: ['orders'] });
    window.history.replaceState({}, '', window.location.pathname);
  }, [confirmation, clearCart, queryClient]);

  const shortId = orderId ? orderId.split('-')[0].toUpperCase() : null;
  const firstName = user?.name?.trim().split(' ')[0] || null;
  const orderForCancel = order
    ? { ...order, cancel_requested_at: cancelRequestedLocal ? order.cancel_requested_at || new Date().toISOString() : order.cancel_requested_at }
    : null;
  const canCancel = orderForCancel ? canCustomerRequestCancel(orderForCancel) : false;
  const pendingCancel = orderForCancel
    ? hasCancelRequestPending(orderForCancel) || cancelRequestedLocal
    : false;

  const handleRequestCancel = () => {
    if (!orderId || !canCancel || canceling || pendingCancel) return;
    openModal({
      title: '¿Cancelar pedido?',
      message: `Vas a solicitar la cancelación del pedido #${shortId} antes del envío. La tienda lo revisará y te devolverá el dinero si aún no se ha enviado.`,
      type: 'confirm',
      actionLabel: 'Sí, solicitar cancelación',
      onConfirm: () => {
        void (async () => {
          setCanceling(true);
          try {
            const res = await api.orders.requestCancel(orderId);
            setCancelRequestedLocal(true);
            openModal({
              title: res.already ? 'Solicitud ya enviada' : 'Solicitud enviada',
              message: res.already
                ? 'Ya habías pedido la cancelación. La tienda lo está gestionando.'
                : 'Hemos avisado a la tienda. Te devolverán el dinero cuando aprueben la cancelación.',
              type: 'success',
            });
          } catch (err: unknown) {
            openModal({
              title: 'No se pudo solicitar',
              message:
                err instanceof Error
                  ? err.message
                  : 'Inténtalo desde el email de confirmación o escribe a la tienda.',
              type: 'warning',
            });
          } finally {
            setCanceling(false);
          }
        })();
      },
    });
  };

  if (!result) {
    return (
      <div className="min-h-[70vh] flex items-center justify-center px-6 py-20 bg-accent">
        <div className="max-w-md w-full bg-white p-10 md:p-14 rounded-[2.5rem] shadow-xl text-center border border-gray-100 space-y-6">
          <div className="bg-primary/10 w-20 h-20 rounded-full flex items-center justify-center mx-auto">
            <ShoppingBag className="w-10 h-10 text-primary" />
          </div>
          <div className="space-y-2">
            <h1 className="text-2xl font-black uppercase italic tracking-tighter">
              Estado de tu pedido
            </h1>
            <p className="text-gray-500 text-sm font-medium leading-relaxed">
              No encontramos una confirmación de pago reciente en esta sesión.
            </p>
          </div>
          <div className="flex flex-col gap-3">
            {isAuthenticated && (
              <Link to="/cuenta">
                <Button className="w-full py-5 font-black tracking-widest uppercase italic">
                  <User className="w-4 h-4 mr-2" />
                  Ir a mi cuenta
                </Button>
              </Link>
            )}
            <Link to="/">
              <Button
                variant={isAuthenticated ? 'outline' : 'primary'}
                className="w-full py-5 font-black tracking-widest uppercase italic"
              >
                Volver a la web
              </Button>
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const isSuccess = result === 'success';
  const resumePaymentPath = orderId ? `/pagar/${orderId}` : '/checkout';

  return (
    <div className="min-h-[70vh] flex items-center justify-center px-6 py-20 bg-accent">
      {isSuccess && reviewOptIn ? (
        <GoogleCustomerReviewsOptIn
          orderId={reviewOptIn.orderId}
          email={reviewOptIn.email}
        />
      ) : null}
      <div className="max-w-lg w-full bg-white p-8 md:p-12 rounded-[2.5rem] shadow-xl border border-gray-100 space-y-8">
        {isSuccess ? (
          <>
            <div className="text-center space-y-4">
              <div className="bg-green-50 w-20 h-20 rounded-full flex items-center justify-center mx-auto">
                <CheckCircle2 className="w-12 h-12 text-green-500" />
              </div>
              <div className="space-y-3">
                {shortId && (
                  <span className="inline-block px-3 py-1 rounded-full bg-green-50 text-green-700 border border-green-200 text-[10px] font-black uppercase tracking-widest">
                    Pedido #{shortId}
                  </span>
                )}
                <h1 className="text-3xl font-black uppercase italic tracking-tighter">
                  ¡Enhorabuena por tu compra!
                </h1>
                <p className="text-gray-500 text-sm font-medium leading-relaxed">
                  {firstName
                    ? `¡Muchas gracias, ${firstName}! Tu pedido se ha confirmado correctamente.`
                    : '¡Muchas gracias por confiar en Modas Me lo Merezco! Tu pedido se ha confirmado correctamente.'}{' '}
                  Te hemos enviado la confirmación por email.
                </p>
              </div>
            </div>

            {order && (
              <div className="space-y-4 text-left border border-gray-100 rounded-2xl p-5 bg-gray-50/80">
                <h2 className="text-[10px] font-black uppercase tracking-[0.25em] text-primary">
                  Resumen de tu compra
                </h2>
                <div className="space-y-3">
                  {(order.items || []).map((item, idx) => (
                    <div key={idx} className="flex items-center gap-3">
                      <div className="w-12 h-14 rounded-lg overflow-hidden bg-white border border-gray-100 shrink-0 flex items-center justify-center">
                        {item.image_url ? (
                          <img
                            src={toDisplayImageUrl(item.image_url) || item.image_url}
                            alt=""
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <ShoppingBag className="w-4 h-4 text-gray-300" />
                        )}
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-xs font-black uppercase italic truncate">{item.name}</p>
                        <OrderItemVariantInfo
                          size={item.size}
                          color={item.color}
                          productName={item.name}
                          quantity={item.quantity}
                        />
                      </div>
                      <p className="text-xs font-black tabular-nums">
                        {(Number(item.price || 0) * Number(item.quantity || 1)).toFixed(2)}€
                      </p>
                    </div>
                  ))}
                </div>
                <div className="pt-3 border-t border-gray-200 space-y-1 text-xs font-bold">
                  <div className="flex justify-between text-gray-500">
                    <span>Envío</span>
                    <span>
                      {isStorePickup(order)
                        ? formatCarrierLabel(order.carrier)
                        : `${Number(order.shipping_cost || 0).toFixed(2)}€`}
                    </span>
                  </div>
                  <div className="flex justify-between text-base font-black">
                    <span>Total</span>
                    <span className="text-primary">{Number(order.total_amount || 0).toFixed(2)}€</span>
                  </div>
                </div>
              </div>
            )}

            {(canCancel || pendingCancel) && (
              <div className="border border-rose-200 bg-rose-50/60 rounded-2xl p-5 space-y-3 text-left">
                <p className="text-[10px] font-black uppercase tracking-widest text-rose-600">
                  ¿Te has equivocado?
                </p>
                <p className="text-xs text-gray-600 font-medium leading-relaxed">
                  Si pediste mala talla o quieres cancelar <strong>antes del envío</strong>, puedes solicitar la devolución ahora. La tienda lo revisará y te devolverá el dinero.
                </p>
                <Button
                  type="button"
                  variant="outline"
                  className="w-full py-4 text-[10px] font-black tracking-widest italic border-rose-300 text-rose-700 hover:bg-rose-600 hover:text-white"
                  onClick={handleRequestCancel}
                  disabled={canceling || pendingCancel}
                >
                  <Undo2 className="w-4 h-4 mr-2" />
                  {pendingCancel
                    ? 'CANCELACIÓN SOLICITADA'
                    : canceling
                      ? 'ENVIANDO…'
                      : 'CANCELAR / DEVOLVER PEDIDO'}
                </Button>
              </div>
            )}

            <div className="flex flex-col gap-3">
              {isAuthenticated && (
                <Link to="/cuenta/pedidos">
                  <Button className="w-full py-5 font-black tracking-widest uppercase italic">
                    <User className="w-4 h-4 mr-2" />
                    Ver mis pedidos
                  </Button>
                </Link>
              )}
              <Link to="/">
                <Button
                  variant={isAuthenticated ? 'outline' : 'primary'}
                  className="w-full py-5 font-black tracking-widest uppercase italic"
                >
                  Volver a la web
                </Button>
              </Link>
            </div>
          </>
        ) : (
          <>
            <div className="text-center space-y-4">
              <div className="bg-amber-50 w-20 h-20 rounded-full flex items-center justify-center mx-auto">
                <Clock className="w-12 h-12 text-amber-500" />
              </div>
              <div className="space-y-3">
                <span className="inline-block px-3 py-1 rounded-full bg-amber-50 text-amber-700 border border-amber-200 text-[10px] font-black uppercase tracking-widest">
                  Aviso de pago pendiente{shortId ? ` · #${shortId}` : ''}
                </span>
                <h1 className="text-3xl font-black uppercase italic tracking-tighter">
                  Pago pendiente
                </h1>
                <p className="text-gray-500 text-sm font-medium leading-relaxed">
                  No se ha completado el pago de tu pedido y no se ha realizado ningún cargo. Tu
                  compra queda pendiente hasta que finalices el pago.
                </p>
              </div>
            </div>
            <div className="flex flex-col gap-3">
              <Link to={resumePaymentPath}>
                <Button className="w-full py-5 font-black tracking-widest uppercase italic">
                  <CreditCard className="w-4 h-4 mr-2" />
                  Volver al pago
                </Button>
              </Link>
              <Link to="/">
                <Button variant="outline" className="w-full py-5 font-black tracking-widest uppercase italic">
                  Volver a la web
                </Button>
              </Link>
            </div>
          </>
        )}
      </div>
    </div>
  );
};

export default PaymentConfirmationPage;
