import { useEffect, useMemo, useState, type FC, type FormEvent } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { Loader2, Package, CheckCircle2 } from 'lucide-react';
import { api } from '@/lib/api';
import type { ReturnOrderSnapshot } from '@/lib/api/returns';
import type { ReturnRequest } from '@/types';
import { RETURN_REASON_LABELS, computeReturnRefundAmount, orderItemKey } from '@/lib/orderReturn';
import { OrderItemVariantInfo } from '@/components/orders/OrderItemVariantInfo';
import { SeoHelmet } from '@/components/seo/SeoHelmet';

type LineState = Record<string, { selected: boolean; quantity: number }>;

const ReturnRequestPage: FC = () => {
  const { orderId = '' } = useParams<{ orderId: string }>();
  const [searchParams] = useSearchParams();
  const tokenFromUrl = searchParams.get('token') || '';

  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [order, setOrder] = useState<ReturnOrderSnapshot | null>(null);
  const [canRequest, setCanRequest] = useState(false);
  const [activeReturn, setActiveReturn] = useState<ReturnRequest | null>(null);
  const [token, setToken] = useState(tokenFromUrl);
  const [lines, setLines] = useState<LineState>({});
  const [reason, setReason] = useState('size');
  const [notes, setNotes] = useState('');
  const [done, setDone] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      if (!orderId) {
        setError('Pedido no indicado.');
        setLoading(false);
        return;
      }
      setLoading(true);
      setError(null);
      try {
        let access = tokenFromUrl;
        if (!access) {
          access = await api.returns.mintAccess(orderId);
        }
        const data = await api.returns.get(orderId, access);
        if (cancelled) return;
        setOrder(data.order);
        setCanRequest(data.canRequest);
        setActiveReturn(data.returnRequest);
        setToken(data.token || access);

        const initial: LineState = {};
        for (const item of data.order.items || []) {
          const key = orderItemKey(item);
          initial[key] = { selected: false, quantity: Number(item.quantity) || 1 };
        }
        setLines(initial);

        if (data.returnRequest && data.returnRequest.status === 'requested') {
          setDone(true);
        }
      } catch (err) {
        if (!cancelled) {
          const msg = err instanceof Error ? err.message : 'No se pudo cargar el pedido';
          setError(
            tokenFromUrl
              ? msg
              : `${msg} Si tienes el email del pedido, usa el botón «Devolver» del correo o inicia sesión.`,
          );
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [orderId, tokenFromUrl]);

  const selectedItems = useMemo(() => {
    if (!order?.items) return [];
    return order.items
      .map((item) => {
        const key = orderItemKey(item);
        const state = lines[key];
        if (!state?.selected) return null;
        return {
          product_id: item.product_id,
          variant_id: item.variant_id,
          size: item.size,
          color: item.color,
          quantity: Math.min(state.quantity, Number(item.quantity) || 1),
          unit_price: Number(item.price) || 0,
          name: item.name,
        };
      })
      .filter(Boolean) as Array<{
      product_id: string;
      variant_id?: number;
      size?: string;
      color?: string;
      quantity: number;
      unit_price: number;
      name: string;
    }>;
  }, [order, lines]);

  const estimated = computeReturnRefundAmount(selectedItems);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!order || submitting) return;
    if (selectedItems.length === 0) {
      setError('Selecciona al menos un artículo');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const created = await api.returns.create({
        orderId: order.order_id,
        token,
        reason,
        customerNotes: notes,
        items: selectedItems,
      });
      setActiveReturn(created);
      setDone(true);
      setCanRequest(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo enviar la solicitud');
    } finally {
      setSubmitting(false);
    }
  };

  const shortId = orderId.split('-')[0]?.toUpperCase() || '';

  return (
    <div className="bg-accent min-h-screen">
      <SeoHelmet title={`Devolver pedido #${shortId}`} noindex />
      <div className="max-w-3xl mx-auto px-6 py-24 md:py-32">
        <header className="mb-12 text-center">
          <h1 className="text-3xl md:text-4xl font-light tracking-[0.15em] uppercase text-secondary mb-4">
            Solicitar devolución
          </h1>
          <div className="w-16 h-px bg-primary mx-auto mb-4" />
          <p className="text-secondary/70 text-sm">
            Pedido <span className="font-semibold text-secondary">#{shortId}</span>
          </p>
        </header>

        {loading ? (
          <div className="flex flex-col items-center gap-4 py-20">
            <Loader2 className="w-8 h-8 animate-spin text-primary" />
            <p className="text-[10px] font-black uppercase tracking-widest text-secondary/50">
              Cargando pedido…
            </p>
          </div>
        ) : error && !order ? (
          <div className="bg-white border border-red-200 p-10 text-center space-y-4">
            <p className="text-red-600 text-sm font-medium">{error}</p>
            <Link to="/devoluciones" className="text-primary text-xs font-bold uppercase tracking-widest">
              Política de devoluciones
            </Link>
          </div>
        ) : done || (activeReturn && activeReturn.status === 'requested') ? (
          <div className="bg-white border border-secondary/10 p-10 md:p-14 text-center space-y-6">
            <CheckCircle2 className="w-12 h-12 text-primary mx-auto" />
            <h2 className="text-xl font-bold uppercase tracking-widest text-secondary">
              Solicitud enviada
            </h2>
            <p className="text-secondary/70 text-sm leading-relaxed max-w-md mx-auto">
              La tienda revisará tu solicitud y te avisaremos por email. Si la aprueban, te enviaremos
              el enlace para elegir el punto Nacex y descargar la etiqueta. El reembolso se hará cuando
              reciban los artículos.
            </p>
            {['approved', 'label_ready'].includes(activeReturn?.status || '') && (
              <Link
                to={`/devolver/${encodeURIComponent(orderId)}/envio?token=${encodeURIComponent(token)}`}
                className="inline-block px-8 py-4 bg-secondary text-white text-[10px] font-black uppercase tracking-widest"
              >
                Continuar con el envío
              </Link>
            )}
          </div>
        ) : activeReturn && !canRequest ? (
          <div className="bg-white border border-secondary/10 p-10 space-y-6 text-center">
            <Package className="w-10 h-10 text-primary mx-auto" />
            <p className="text-sm text-secondary/80">
              Ya hay una devolución en curso (estado:{' '}
              <strong>{activeReturn.status}</strong>).
            </p>
            {['approved', 'label_ready'].includes(activeReturn.status) && (
              <Link
                to={`/devolver/${encodeURIComponent(orderId)}/envio?token=${encodeURIComponent(token)}`}
                className="inline-block px-8 py-4 bg-secondary text-white text-[10px] font-black uppercase tracking-widest"
              >
                Ir a etiqueta / punto Nacex
              </Link>
            )}
          </div>
        ) : !canRequest ? (
          <div className="bg-white border border-secondary/10 p-10 text-center space-y-4">
            <p className="text-secondary/70 text-sm leading-relaxed">
              Este pedido aún no admite devolución online (debe estar enviado o entregado y dentro de
              14 días). Si acabas de comprar, espera al envío o usa la cancelación previa si está
              disponible.
            </p>
            <Link to="/cuenta/pedidos" className="text-primary text-xs font-bold uppercase tracking-widest">
              Ver mis pedidos
            </Link>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="bg-white border border-secondary/10 p-8 md:p-12 space-y-10">
            <section className="space-y-4">
              <h2 className="text-[11px] font-black uppercase tracking-[0.25em] text-primary">
                Artículos a devolver
              </h2>
              <div className="space-y-3">
                {(order?.items || []).map((item) => {
                  const key = orderItemKey(item);
                  const state = lines[key] || { selected: false, quantity: item.quantity };
                  return (
                    <label
                      key={key}
                      className={`flex flex-col sm:flex-row sm:items-center gap-4 p-4 border rounded-none cursor-pointer transition-colors ${
                        state.selected ? 'border-primary bg-primary/5' : 'border-secondary/10'
                      }`}
                    >
                      <div className="flex items-start gap-4 flex-1">
                        <input
                          type="checkbox"
                          className="mt-1 accent-primary"
                          checked={state.selected}
                          onChange={(e) =>
                            setLines((prev) => ({
                              ...prev,
                              [key]: { ...state, selected: e.target.checked },
                            }))
                          }
                        />
                        <div>
                          <p className="text-sm font-bold uppercase text-secondary tracking-tight">
                            {item.name}
                          </p>
                          <OrderItemVariantInfo
                            size={item.size}
                            color={item.color}
                            productName={item.name}
                          />
                          <p className="text-xs text-secondary/50 mt-1">
                            {Number(item.price).toFixed(2)} € · máx. {item.quantity} ud.
                          </p>
                        </div>
                      </div>
                      {state.selected && (
                        <div className="flex items-center gap-2 sm:ml-auto">
                          <span className="text-[10px] font-black uppercase tracking-widest text-secondary/40">
                            Cantidad
                          </span>
                          <input
                            type="number"
                            min={1}
                            max={item.quantity}
                            value={state.quantity}
                            onChange={(e) =>
                              setLines((prev) => ({
                                ...prev,
                                [key]: {
                                  ...state,
                                  quantity: Math.max(
                                    1,
                                    Math.min(Number(item.quantity), Number(e.target.value) || 1),
                                  ),
                                },
                              }))
                            }
                            className="w-16 border border-secondary/20 px-2 py-1 text-sm text-center"
                          />
                        </div>
                      )}
                    </label>
                  );
                })}
              </div>
            </section>

            <section className="space-y-4">
              <h2 className="text-[11px] font-black uppercase tracking-[0.25em] text-primary">
                Motivo
              </h2>
              <select
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                className="w-full border border-secondary/20 px-4 py-3 text-sm bg-white"
              >
                {Object.entries(RETURN_REASON_LABELS).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
              <textarea
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                rows={3}
                placeholder="Notas adicionales (opcional)"
                className="w-full border border-secondary/20 px-4 py-3 text-sm resize-y"
              />
            </section>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-4 border-t border-secondary/10">
              <p className="text-sm text-secondary/70">
                Importe estimado:{' '}
                <strong className="text-secondary">{estimated.toFixed(2)} €</strong>
              </p>
              <button
                type="submit"
                disabled={submitting || selectedItems.length === 0}
                className="px-8 py-4 bg-secondary text-white text-[10px] font-black uppercase tracking-widest disabled:opacity-40"
              >
                {submitting ? 'Enviando…' : 'Enviar solicitud'}
              </button>
            </div>

            {error && <p className="text-sm text-red-600 text-center">{error}</p>}

            <p className="text-[11px] text-secondary/50 leading-relaxed text-center">
              La propietaria evaluará la solicitud. Si se aprueba, generarás la etiqueta Nacex y
              elegirás el punto de entrega. El dinero se reembolsa cuando la tienda confirme la
              recepción.
            </p>
          </form>
        )}
      </div>
    </div>
  );
};

export default ReturnRequestPage;
