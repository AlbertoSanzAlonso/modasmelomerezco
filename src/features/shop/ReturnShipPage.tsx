import { useEffect, useState, type FC } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { Loader2, Download, MapPin } from 'lucide-react';
import { api } from '@/lib/api';
import { fetchNacexLabel } from '@/lib/api/shipping';
import type { ReturnDropoffPoint, ReturnRequest } from '@/types';
import { NacexPointSelector } from '@/features/shop/components/NacexPointSelector';
import { SeoHelmet } from '@/components/seo/SeoHelmet';
import { returnStatusLabel } from '@/lib/orderReturn';

const ReturnShipPage: FC = () => {
  const { orderId = '' } = useParams<{ orderId: string }>();
  const [searchParams] = useSearchParams();
  const tokenFromUrl = searchParams.get('token') || '';

  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [token, setToken] = useState(tokenFromUrl);
  const [returnRequest, setReturnRequest] = useState<ReturnRequest | null>(null);
  const [zip, setZip] = useState('');
  const [selectedPoint, setSelectedPoint] = useState<ReturnDropoffPoint | null>(null);
  const [labelUrl, setLabelUrl] = useState<string | null>(null);
  const [tracking, setTracking] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      if (!orderId) {
        setError('Pedido no indicado.');
        setLoading(false);
        return;
      }
      try {
        let access = tokenFromUrl;
        if (!access) {
          access = await api.returns.mintAccess(orderId);
        }
        const data = await api.returns.get(orderId, access);
        if (cancelled) return;
        setToken(data.token || access);
        setReturnRequest(data.returnRequest);
        setZip(data.order.shipping_zip || '');
        if (data.returnRequest?.dropoff_point) {
          setSelectedPoint(data.returnRequest.dropoff_point);
        }
        if (data.returnRequest?.nacex_tracking) {
          setTracking(data.returnRequest.nacex_tracking);
          const url = await fetchNacexLabel(undefined, data.returnRequest.nacex_tracking);
          if (!cancelled) setLabelUrl(url);
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'No se pudo cargar');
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

  const canGenerate =
    returnRequest &&
    (returnRequest.status === 'approved' || returnRequest.status === 'label_ready') &&
    !tracking;

  const handleGenerate = async () => {
    if (!returnRequest || !selectedPoint || busy) return;
    setBusy(true);
    setError(null);
    try {
      const result = await api.returns.setDropoff({
        orderId,
        token,
        returnId: returnRequest.id,
        dropoffPoint: selectedPoint,
      });
      setReturnRequest(result.returnRequest);
      setTracking(result.tracking);
      const url = await fetchNacexLabel(undefined, result.tracking);
      setLabelUrl(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo generar la etiqueta');
    } finally {
      setBusy(false);
    }
  };

  const shortId = orderId.split('-')[0]?.toUpperCase() || '';

  return (
    <div className="bg-accent min-h-screen">
      <SeoHelmet title={`Envío de devolución #${shortId}`} noindex />
      <div className="max-w-3xl mx-auto px-6 py-24 md:py-32">
        <header className="mb-12 text-center">
          <h1 className="text-3xl md:text-4xl font-light tracking-[0.15em] uppercase text-secondary mb-4">
            Etiqueta de devolución
          </h1>
          <div className="w-16 h-px bg-primary mx-auto mb-4" />
          <p className="text-secondary/70 text-sm">
            Pedido <span className="font-semibold text-secondary">#{shortId}</span>
            {returnRequest && (
              <>
                {' '}
                · {returnStatusLabel(returnRequest.status)}
              </>
            )}
          </p>
        </header>

        {loading ? (
          <div className="flex flex-col items-center gap-4 py-20">
            <Loader2 className="w-8 h-8 animate-spin text-primary" />
          </div>
        ) : error && !returnRequest ? (
          <div className="bg-white border border-red-200 p-10 text-center">
            <p className="text-red-600 text-sm">{error}</p>
          </div>
        ) : !returnRequest || returnRequest.status === 'requested' ? (
          <div className="bg-white border border-secondary/10 p-10 text-center space-y-4">
            <p className="text-sm text-secondary/70">
              Tu solicitud aún está pendiente de aprobación. Te avisaremos por email.
            </p>
            <Link
              to={`/devolver/${encodeURIComponent(orderId)}?token=${encodeURIComponent(token)}`}
              className="text-primary text-xs font-bold uppercase tracking-widest"
            >
              Ver solicitud
            </Link>
          </div>
        ) : returnRequest.status === 'rejected' ? (
          <div className="bg-white border border-secondary/10 p-10 text-center">
            <p className="text-sm text-secondary/70">
              Esta devolución no fue aprobada.
              {returnRequest.admin_notes ? ` ${returnRequest.admin_notes}` : ''}
            </p>
          </div>
        ) : (
          <div className="bg-white border border-secondary/10 p-8 md:p-12 space-y-10">
            {!tracking && (
              <>
                <section className="space-y-4">
                  <h2 className="text-[11px] font-black uppercase tracking-[0.25em] text-primary flex items-center gap-2">
                    <MapPin className="w-4 h-4" />
                    Punto Nacex donde dejarás el paquete
                  </h2>
                  <div className="flex gap-3 items-end">
                    <div className="flex-1">
                      <label className="text-[10px] font-black uppercase tracking-widest text-secondary/40">
                        Código postal
                      </label>
                      <input
                        type="text"
                        value={zip}
                        onChange={(e) => setZip(e.target.value.replace(/\D/g, '').slice(0, 5))}
                        className="w-full border border-secondary/20 px-4 py-3 text-sm mt-1"
                        placeholder="29630"
                      />
                    </div>
                  </div>
                  {zip.length >= 5 && (
                    <NacexPointSelector
                      zipCode={zip}
                      selectedPoint={selectedPoint}
                      onSelect={(point) =>
                        setSelectedPoint({
                          id: point.id,
                          name: point.name,
                          address: point.address,
                          city: point.city,
                          zip: point.zip,
                        })
                      }
                    />
                  )}
                </section>

                <button
                  type="button"
                  disabled={!canGenerate || !selectedPoint || busy}
                  onClick={() => void handleGenerate()}
                  className="w-full py-4 bg-secondary text-white text-[10px] font-black uppercase tracking-widest disabled:opacity-40"
                >
                  {busy ? 'Generando etiqueta…' : 'Generar etiqueta de devolución'}
                </button>
              </>
            )}

            {tracking && (
              <section className="space-y-6 text-center">
                <p className="text-sm text-secondary/80">
                  Nº de expedición: <strong className="text-secondary">{tracking}</strong>
                </p>
                {returnRequest.dropoff_point && (
                  <p className="text-xs text-secondary/60">
                    Punto: {returnRequest.dropoff_point.name} — {returnRequest.dropoff_point.address},{' '}
                    {returnRequest.dropoff_point.zip} {returnRequest.dropoff_point.city}
                  </p>
                )}
                {labelUrl ? (
                  <a
                    href={labelUrl}
                    download={`etiqueta-devolucion-${shortId}.png`}
                    className="inline-flex items-center gap-2 px-8 py-4 bg-primary text-white text-[10px] font-black uppercase tracking-widest"
                  >
                    <Download className="w-4 h-4" />
                    Descargar etiqueta
                  </a>
                ) : (
                  <a
                    href={`/api/nacex?method=get_etiqueta&codExp=${encodeURIComponent(tracking)}`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-2 px-8 py-4 bg-primary text-white text-[10px] font-black uppercase tracking-widest"
                  >
                    <Download className="w-4 h-4" />
                    Abrir etiqueta
                  </a>
                )}
                {labelUrl && (
                  <div className="border border-secondary/10 p-4 bg-accent/40">
                    <img src={labelUrl} alt="Etiqueta de devolución" className="max-w-full mx-auto" />
                  </div>
                )}
                <div className="text-left text-xs text-secondary/60 space-y-2 leading-relaxed border-t border-secondary/10 pt-6">
                  <p className="font-bold uppercase tracking-widest text-secondary text-[10px]">
                    Instrucciones
                  </p>
                  <ol className="list-decimal pl-5 space-y-1">
                    <li>Imprime la etiqueta y pégala en el paquete (sin cubrir códigos de barras).</li>
                    <li>Empaqueta los artículos con etiquetas originales y sin usar.</li>
                    <li>Entrégalo en el punto Nacex elegido. Conserva el resguardo.</li>
                    <li>
                      Cuando la tienda confirme la recepción, te reembolsarán el importe de los
                      artículos.
                    </li>
                  </ol>
                </div>
              </section>
            )}

            {error && <p className="text-sm text-red-600 text-center">{error}</p>}
          </div>
        )}
      </div>
    </div>
  );
};

export default ReturnShipPage;
