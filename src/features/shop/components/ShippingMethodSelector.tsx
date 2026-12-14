import React from 'react';
import { Truck, CheckCircle2 } from 'lucide-react';

type ShippingOption = 'home' | 'local' | 'nacex_point';

import { NacexPointSelector } from './NacexPointSelector';

interface ShippingMethodSelectorProps {
  selectedOption: ShippingOption;
  onSelect: (option: ShippingOption) => void;
  selectedPoint?: string;
  onPointSelect?: (point: any) => void;
  zipCode?: string;
  freeShipping?: boolean;
  /** Si false, no muestra el buscador de puntos (p. ej. wizard: puntos en el paso de dirección). */
  showPointSelector?: boolean;
  className?: string;
}

export const ShippingMethodSelector: React.FC<ShippingMethodSelectorProps> = ({
  selectedOption,
  onSelect,
  selectedPoint,
  onPointSelect,
  zipCode,
  freeShipping = false,
  showPointSelector = true,
  className = '',
}) => {
  const paidShippingLabel = freeShipping ? 'Gratis' : '5,50€';
  const optionClass = (active: boolean, extra = '') =>
    `rounded-xl md:rounded-2xl border cursor-pointer transition-all flex items-center gap-3 p-3 md:p-6 md:flex-col md:items-stretch md:gap-4 ${
      active
        ? 'bg-primary/5 border-primary shadow-md md:shadow-lg'
        : 'bg-white/5 border-white/10 hover:border-white/30'
    } ${extra}`.trim();

  return (
    <section className={`bg-secondary/5 p-4 md:p-8 border border-secondary/10 rounded-xl md:rounded-2xl ${className}`.trim()}>
      <div className="flex items-center gap-3 md:gap-4 mb-4 md:mb-8">
        <Truck className="text-primary w-4 h-4 md:w-5 md:h-5" />
        <h3 className="text-[10px] md:text-xs font-black tracking-[0.3em] md:tracking-[0.4em] uppercase text-secondary">
          Método de Envío
        </h3>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-2 md:gap-4">
        {/* Local Pickup */}
        <div
          onClick={() => onSelect('local')}
          className={optionClass(selectedOption === 'local')}
        >
          <div className="flex justify-between items-center shrink-0 md:w-full">
            <div
              className={`w-6 h-6 flex items-center justify-center font-black text-xs rounded-full border-2 ${
                selectedOption === 'local'
                  ? 'bg-primary border-primary text-white'
                  : 'border-secondary/20 text-secondary/40'
              }`}
            >
              L
            </div>
            {selectedOption === 'local' && (
              <CheckCircle2 className="hidden md:block w-4 h-4 text-primary" />
            )}
          </div>
          <div className="min-w-0 flex-1 md:flex-none">
            <p className="text-[10px] font-black uppercase tracking-widest text-secondary">
              Recogida en local
            </p>
            <p className="text-[9px] text-secondary/40 uppercase tracking-tighter mt-0.5 md:mt-1">
              C/ Sol, 5 - Benalmádena (Gratis)
            </p>
          </div>
          {selectedOption === 'local' && (
            <CheckCircle2 className="md:hidden w-4 h-4 text-primary shrink-0" />
          )}
        </div>

        {/* Nacex Point */}
        <div
          onClick={() => onSelect('nacex_point')}
          className={optionClass(selectedOption === 'nacex_point')}
        >
          <div className="flex justify-between items-center shrink-0 md:w-full">
            <div
              className={`w-6 h-6 flex items-center justify-center font-black text-xs rounded-full border-2 ${
                selectedOption === 'nacex_point'
                  ? 'bg-primary border-primary text-white'
                  : 'border-secondary/20 text-secondary/40'
              }`}
            >
              N
            </div>
            {selectedOption === 'nacex_point' && (
              <CheckCircle2 className="hidden md:block w-4 h-4 text-primary" />
            )}
          </div>
          <div className="min-w-0 flex-1 md:flex-none">
            <p className="text-[10px] font-black uppercase tracking-widest text-secondary">
              Punto Nacex (48h)
            </p>
            <p className="text-[9px] text-secondary/40 uppercase tracking-tighter mt-0.5 md:mt-1">
              Entrega en punto de recogida ({paidShippingLabel})
            </p>
          </div>
          {selectedOption === 'nacex_point' && (
            <CheckCircle2 className="md:hidden w-4 h-4 text-primary shrink-0" />
          )}
        </div>

        {/* Home Delivery */}
        <div
          onClick={() => onSelect('home')}
          className={optionClass(selectedOption === 'home', 'col-span-1 md:col-span-2')}
        >
          <div className="flex justify-between items-center shrink-0 md:w-full">
            <Truck
              className={`w-5 h-5 md:w-6 md:h-6 ${
                selectedOption === 'home' ? 'text-primary' : 'text-secondary/40'
              }`}
            />
            {selectedOption === 'home' && (
              <CheckCircle2 className="hidden md:block w-4 h-4 text-primary" />
            )}
          </div>
          <div className="min-w-0 flex-1 md:flex-none">
            <p className="text-[10px] font-black uppercase tracking-widest text-secondary">
              Envío a domicilio (48h)
            </p>
            <p className="text-[9px] text-secondary/40 uppercase tracking-tighter mt-0.5 md:mt-1">
              Entrega en tu dirección ({paidShippingLabel})
            </p>
          </div>
          {selectedOption === 'home' && (
            <CheckCircle2 className="md:hidden w-4 h-4 text-primary shrink-0" />
          )}
        </div>
      </div>

      {showPointSelector && selectedOption === 'nacex_point' && (
        <NacexPointSelector 
          selectedPoint={selectedPoint}
          onSelect={onPointSelect || (() => {})}
          zipCode={zipCode}
        />
      )}
    </section>
  );
};
