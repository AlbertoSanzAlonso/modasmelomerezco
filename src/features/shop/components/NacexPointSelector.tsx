import React, { useState, useEffect, useCallback, Suspense, lazy } from 'react';
import { createPortal } from 'react-dom';
import { MapPin, CheckCircle2, Search, Loader2, X, ChevronRight } from 'lucide-react';
import { AnimatePresence, motion } from 'framer-motion';

// Lazy load the map component to reduce initial bundle size
const NacexMap = lazy(() => import('./NacexMap').then(module => ({ default: module.NacexMap })));

interface NacexPoint {
  id: string;
  name: string;
  address: string;
  city: string;
  zip: string;
  lat?: string;
  lng?: string;
}

interface NacexPointSelectorProps {
  className?: string;
  onSelect: (point: NacexPoint) => void;
  selectedPoint?: any;
  zipCode?: string;
}

function isPointSelected(selectedPoint: any, point: NacexPoint): boolean {
  if (!selectedPoint) return false;
  if (typeof selectedPoint === 'string') {
    return selectedPoint.includes(point.id) || selectedPoint === point.name;
  }
  return selectedPoint.id === point.id || selectedPoint.name === point.name;
}

function selectedPointLabel(selectedPoint: any): string {
  if (!selectedPoint) return '';
  if (typeof selectedPoint === 'string') return selectedPoint;
  return selectedPoint?.name || String(selectedPoint);
}

type PointsContentProps = {
  points: NacexPoint[];
  selectedPoint: any;
  zipCode?: string;
  isLoading: boolean;
  error: string | null;
  onSelect: (point: NacexPoint) => void;
  showMap?: boolean;
};

const PointsContent: React.FC<PointsContentProps> = ({
  points,
  selectedPoint,
  zipCode,
  isLoading,
  error,
  onSelect,
  showMap = false,
}) => {
  if (isLoading) {
    return (
      <div className="flex flex-col items-center gap-3 md:gap-4 py-10 md:py-12">
        <Loader2 className="w-6 h-6 md:w-8 md:h-8 text-primary animate-spin" />
        <p className="text-[10px] font-black uppercase tracking-[0.3em] text-primary/40 animate-pulse">
          Buscando tiendas cercanas...
        </p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="p-4 md:p-6 bg-red-500/5 border border-red-500/10 rounded-xl md:rounded-2xl text-center">
        <p className="text-[11px] font-black text-red-500 uppercase tracking-widest">{error}</p>
      </div>
    );
  }

  return (
    <div className="space-y-2 md:space-y-4">
      {points.map((point) => {
        const isSelected = isPointSelected(selectedPoint, point);
        return (
          <div key={point.id} className="space-y-2 md:space-y-4">
            <button
              type="button"
              onClick={() => onSelect(point)}
              className={`group w-full text-left p-3 md:p-5 rounded-xl md:rounded-2xl border-2 cursor-pointer transition-all duration-300 flex items-center justify-between gap-2 ${
                isSelected
                  ? 'bg-primary/5 border-primary shadow-md'
                  : 'bg-secondary/5 border-transparent hover:border-primary/20 hover:bg-white hover:shadow-lg'
              }`}
            >
              <div className="flex-1 min-w-0">
                <p
                  className={`text-[11px] md:text-[13px] font-black uppercase tracking-tight italic truncate ${
                    isSelected ? 'text-primary' : 'text-secondary'
                  }`}
                >
                  {point.name}
                </p>
                <div className="mt-1 md:mt-2 flex flex-wrap items-center gap-x-3 gap-y-0.5">
                  <p className="text-[9px] md:text-[10px] text-secondary/60 uppercase tracking-widest font-bold truncate max-w-full">
                    {point.address}
                  </p>
                  <span className="text-[8px] md:text-[9px] text-primary/40 font-black uppercase tracking-[0.2em]">
                    {point.city} • {point.zip}
                  </span>
                </div>
              </div>

              <div
                className={`shrink-0 p-2 md:p-3 rounded-xl md:rounded-2xl transition-all duration-500 ${
                  isSelected
                    ? 'bg-primary text-white'
                    : 'bg-white text-secondary/10 opacity-0 group-hover:opacity-100'
                }`}
              >
                {isSelected ? (
                  <CheckCircle2 className="w-4 h-4 md:w-5 md:h-5" />
                ) : (
                  <MapPin className="w-3.5 h-3.5 md:w-4 md:h-4" />
                )}
              </div>
            </button>

            {showMap && isSelected && point.lat && point.lng && (
              <div className="hidden md:block">
                <Suspense
                  fallback={
                    <div className="h-[220px] w-full bg-secondary/5 rounded-2xl animate-pulse flex items-center justify-center text-[10px] uppercase font-black tracking-widest text-secondary/30">
                      Cargando mapa...
                    </div>
                  }
                >
                  <NacexMap
                    lat={parseFloat(point.lat)}
                    lng={parseFloat(point.lng)}
                    name={point.name}
                    address={point.address}
                  />
                </Suspense>
              </div>
            )}
          </div>
        );
      })}

      {zipCode && zipCode.length === 5 && points.length === 0 && (
        <div className="py-6 md:py-12 border-2 border-dashed border-secondary/10 rounded-xl md:rounded-3xl flex flex-col items-center justify-center text-center">
          <Search className="w-6 h-6 md:w-8 md:h-8 text-secondary/10 mb-3 md:mb-4" />
          <p className="text-[10px] text-secondary/30 font-black uppercase tracking-[0.2em] max-w-[200px]">
            No hay puntos Nacex registrados en el código postal {zipCode}
          </p>
        </div>
      )}
    </div>
  );
};

function NacexPointModal({
  open,
  onClose,
  zipCode,
  points,
  selectedPoint,
  isLoading,
  error,
  onSelect,
}: {
  open: boolean;
  onClose: () => void;
  zipCode?: string;
  points: NacexPoint[];
  selectedPoint: any;
  isLoading: boolean;
  error: string | null;
  onSelect: (point: NacexPoint) => void;
}) {
  if (typeof document === 'undefined') return null;

  return createPortal(
    <AnimatePresence>
      {open && (
        <div key="nacex-point-modal" className="fixed inset-0 z-[200]">
          <motion.div
            key="nacex-point-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            onClick={onClose}
            className="absolute inset-0 bg-black/50 backdrop-blur-sm"
            aria-hidden
          />

          {/* Móvil: bottom sheet */}
          <motion.div
            key="nacex-point-sheet"
            role="dialog"
            aria-modal="true"
            aria-label="Seleccionar Punto Nacex"
            initial={{ y: '100%' }}
            animate={{ y: 0 }}
            exit={{ y: '100%' }}
            transition={{ type: 'spring', damping: 28, stiffness: 320 }}
            className="md:hidden absolute inset-x-0 bottom-0 max-h-[88vh] bg-white rounded-t-3xl shadow-2xl flex flex-col pointer-events-auto"
          >
            <div className="flex justify-center pt-3 pb-1 shrink-0">
              <div className="w-10 h-1 rounded-full bg-secondary/15" />
            </div>
            <div className="flex items-center justify-between gap-3 px-5 pb-4 pt-2 border-b border-secondary/5 shrink-0">
              <div className="min-w-0">
                <h2 className="text-[11px] font-black uppercase tracking-[0.3em] text-secondary">
                  Puntos Nacex.Shop
                </h2>
                <p className="text-[9px] text-secondary/40 uppercase tracking-widest mt-1.5 font-bold truncate">
                  {zipCode ? `Cerca de ${zipCode}` : 'Introduce tu código postal'}
                </p>
              </div>
              <button
                type="button"
                aria-label="Cerrar"
                onClick={onClose}
                className="p-2 rounded-full hover:bg-secondary/5 transition-colors shrink-0"
              >
                <X className="w-5 h-5 text-secondary" />
              </button>
            </div>
            <div className="overflow-y-auto overscroll-contain px-4 py-3 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
              <PointsContent
                points={points}
                selectedPoint={selectedPoint}
                zipCode={zipCode}
                isLoading={isLoading}
                error={error}
                onSelect={onSelect}
                showMap={false}
              />
            </div>
          </motion.div>

          {/* Desktop: modal centrado */}
          <div className="hidden md:flex absolute inset-0 items-center justify-center p-6 pointer-events-none">
            <motion.div
              key="nacex-point-dialog"
              role="dialog"
              aria-modal="true"
              aria-label="Seleccionar Punto Nacex"
              initial={{ opacity: 0, scale: 0.96, y: 12 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 12 }}
              transition={{ duration: 0.2 }}
              className="pointer-events-auto w-full max-w-2xl max-h-[85vh] bg-white rounded-[2rem] shadow-2xl flex flex-col overflow-hidden"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between gap-4 px-8 py-6 border-b border-secondary/5 shrink-0">
                <div className="flex items-center gap-4 min-w-0">
                  <div className="bg-primary/10 p-3 rounded-2xl shrink-0">
                    <MapPin className="text-primary w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <h2 className="text-[12px] font-black uppercase tracking-[0.25em] text-secondary">
                      Puntos Nacex.Shop
                    </h2>
                    <p className="text-[10px] text-secondary/40 uppercase tracking-widest mt-1.5 font-bold truncate">
                      {zipCode ? `Cerca de ${zipCode}` : 'Introduce tu código postal'}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  aria-label="Cerrar"
                  onClick={onClose}
                  className="p-2.5 rounded-full hover:bg-secondary/5 transition-colors shrink-0"
                >
                  <X className="w-5 h-5 text-secondary" />
                </button>
              </div>
              <div className="overflow-y-auto overscroll-contain px-8 py-6">
                <PointsContent
                  points={points}
                  selectedPoint={selectedPoint}
                  zipCode={zipCode}
                  isLoading={isLoading}
                  error={error}
                  onSelect={onSelect}
                  showMap
                />
              </div>
            </motion.div>
          </div>
        </div>
      )}
    </AnimatePresence>,
    document.body
  );
}

export const NacexPointSelector: React.FC<NacexPointSelectorProps> = ({
  className = '',
  onSelect,
  selectedPoint,
  zipCode,
}) => {
  const [points, setPoints] = useState<NacexPoint[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [modalOpen, setModalOpen] = useState(false);

  useEffect(() => {
    const fetchPoints = async () => {
      if (!zipCode || zipCode.length < 5) return;

      setIsLoading(true);
      setError(null);
      try {
        const response = await fetch(`/api/nacex?method=get_puntos_shop&cp=${zipCode}`);
        const data = await response.json();

        if (!Array.isArray(data)) {
          console.error('Invalid data received:', data);
          setError('Nacex no ha devuelto puntos válidos para este CP.');
          setPoints([]);
          return;
        }

        setPoints(data);
      } catch (err) {
        console.error('Error fetching Nacex points:', err);
        setError('No se pudieron cargar los puntos Nacex. Inténtalo de nuevo.');
      } finally {
        setIsLoading(false);
      }
    };

    fetchPoints();
  }, [zipCode]);

  useEffect(() => {
    if (!modalOpen) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, [modalOpen]);

  const handleSelect = useCallback(
    (point: NacexPoint) => {
      onSelect(point);
      setModalOpen(false);
    },
    [onSelect]
  );

  const hasSelection = Boolean(selectedPoint);
  const zipReady = Boolean(zipCode && zipCode.length >= 5);

  return (
    <>
      <div className={className}>
        <button
          type="button"
          onClick={() => setModalOpen(true)}
          disabled={!zipReady}
          className={`w-full text-left px-3 py-2.5 md:px-4 md:py-3 rounded-lg md:rounded-xl border transition-all flex items-center gap-2.5 md:gap-3 ${
            hasSelection
              ? 'bg-primary/5 border-primary'
              : 'bg-gray-50 border-gray-200 hover:border-primary/40'
          } ${!zipReady ? 'opacity-50 cursor-not-allowed' : ''}`}
        >
          <div className="bg-primary/10 p-2 rounded-lg shrink-0">
            <MapPin className="text-primary w-4 h-4" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-[10px] md:text-[11px] font-black uppercase tracking-widest text-secondary leading-none">
              {hasSelection ? 'Punto Nacex seleccionado' : 'Elegir Punto Nacex'}
            </p>
            <p className="text-[9px] md:text-[10px] text-secondary/50 uppercase tracking-widest mt-1 font-bold truncate">
              {!zipReady
                ? 'Introduce el código postal primero'
                : hasSelection
                  ? selectedPointLabel(selectedPoint)
                  : zipCode
                    ? `Buscar cerca de ${zipCode}`
                    : 'Selecciona un punto de recogida'}
            </p>
          </div>
          <ChevronRight className="w-4 h-4 text-secondary/30 shrink-0" />
        </button>
      </div>

      <NacexPointModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        zipCode={zipCode}
        points={points}
        selectedPoint={selectedPoint}
        isLoading={isLoading}
        error={error}
        onSelect={handleSelect}
      />
    </>
  );
};
