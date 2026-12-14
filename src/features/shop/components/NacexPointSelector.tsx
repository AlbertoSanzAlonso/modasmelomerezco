import React, { useState, useEffect, Suspense, lazy } from 'react';
import { MapPin, CheckCircle2, Search, Loader2 } from 'lucide-react';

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
  onSelect: (point: NacexPoint) => void;
  selectedPoint?: any;
  zipCode?: string;
}

export const NacexPointSelector: React.FC<NacexPointSelectorProps> = ({ onSelect, selectedPoint, zipCode }) => {
  const [points, setPoints] = useState<NacexPoint[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const fetchPoints = async () => {
      if (!zipCode || zipCode.length < 5) return;

      setIsLoading(true);
      setError(null);
      try {
        const response = await fetch(`/api/nacex?method=get_puntos_shop&cp=${zipCode}`);
        const data = await response.json();

        // Si recibimos un string de error o algo raro, lo manejamos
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

  return (
    <div className="mt-3 md:mt-8 p-3 md:p-8 bg-white border border-primary/10 rounded-xl md:rounded-[2.5rem] shadow-lg md:shadow-xl shadow-primary/5 animate-in fade-in slide-in-from-top-6 duration-700">
      <div className="flex items-center gap-3 md:gap-5 mb-3 md:mb-8">
        <div className="bg-primary/10 p-2 md:p-4 rounded-xl md:rounded-2xl shadow-inner shrink-0">
          <MapPin className="text-primary w-4 h-4 md:w-6 md:h-6" />
        </div>
        <div className="min-w-0">
          <h4 className="text-[11px] md:text-[12px] font-black uppercase tracking-[0.2em] text-secondary leading-none">
            Puntos Nacex.Shop
          </h4>
          <p className="text-[9px] md:text-[10px] text-secondary/40 uppercase tracking-widest mt-1.5 md:mt-2 font-bold truncate">
            {zipCode ? `Cerca de ${zipCode}` : 'Introduce tu código postal'}
          </p>
        </div>
      </div>

      {isLoading ? (
        <div className="flex flex-col items-center py-6 md:py-12 gap-3 md:gap-4">
          <Loader2 className="w-6 h-6 md:w-8 md:h-8 text-primary animate-spin" />
          <p className="text-[10px] font-black uppercase tracking-[0.3em] text-primary/40 animate-pulse">
            Buscando tiendas cercanas...
          </p>
        </div>
      ) : error ? (
        <div className="p-4 md:p-6 bg-red-500/5 border border-red-500/10 rounded-xl md:rounded-2xl text-center">
          <p className="text-[11px] font-black text-red-500 uppercase tracking-widest">{error}</p>
        </div>
      ) : (
        <div className="space-y-2 md:space-y-4 max-h-[38vh] md:max-h-none overflow-y-auto overscroll-contain">
          {points.map((point) => {
            const isSelected = selectedPoint && (
              typeof selectedPoint === 'string'
                ? (selectedPoint.includes(point.id) || selectedPoint === point.name)
                : (selectedPoint.id === point.id || selectedPoint.name === point.name)
            );
            return (
              <div key={point.id} className="space-y-2 md:space-y-4">
                <div
                  onClick={() => onSelect(point)}
                  className={`group p-3 md:p-6 rounded-xl md:rounded-4xl border-2 cursor-pointer transition-all duration-300 flex items-center justify-between gap-2 ${
                    isSelected
                      ? 'bg-primary/5 border-primary shadow-md md:shadow-xl md:scale-[1.01]'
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
                </div>

                {isSelected && point.lat && point.lng && (
                  <div className="hidden md:block">
                    <Suspense
                      fallback={
                        <div className="h-[250px] w-full bg-secondary/5 rounded-3xl animate-pulse flex items-center justify-center text-[10px] uppercase font-black tracking-widest text-secondary/30">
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
      )}

      {selectedPoint && (
        <div className="mt-3 md:mt-8 pt-3 md:pt-6 border-t border-secondary/5 flex items-center justify-between gap-2 animate-in slide-in-from-bottom-2 duration-500">
          <div className="flex items-center gap-2 md:gap-3 min-w-0">
            <div className="w-2 h-2 bg-primary rounded-full animate-ping shrink-0" />
            <p className="text-[8px] md:text-[9px] font-black text-secondary uppercase tracking-[0.2em] md:tracking-[0.3em] truncate">
              Seleccionado
            </p>
          </div>
          <p className="text-[9px] md:text-[10px] font-black text-primary uppercase italic tracking-tight bg-primary/5 px-2 md:px-4 py-1.5 md:py-2 rounded-lg md:rounded-xl border border-primary/10 truncate max-w-[55%]">
            {typeof selectedPoint === 'string' ? selectedPoint : selectedPoint?.name || selectedPoint}
          </p>
        </div>
      )}
    </div>
  );
};
