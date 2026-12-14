import React from 'react';
import { CreditCard, CheckCircle2 } from 'lucide-react';

type PaymentMethodType = 'card' | 'bizum';

interface PaymentMethodSelectorProps {
  selectedMethod: PaymentMethodType;
  onSelect: (method: PaymentMethodType) => void;
}

export const PaymentMethodSelector: React.FC<PaymentMethodSelectorProps> = ({
  selectedMethod,
  onSelect
}) => {
  const optionClass = (active: boolean) =>
    `rounded-xl md:rounded-2xl border cursor-pointer transition-all flex items-center gap-3 p-3 md:p-6 md:flex-col md:items-stretch md:gap-4 ${
      active
        ? 'bg-primary/5 border-primary shadow-md md:shadow-lg'
        : 'bg-white/5 border-white/10 hover:border-white/30'
    }`;

  return (
    <section className="bg-secondary/5 p-4 md:p-8 border border-secondary/10 rounded-xl md:rounded-2xl">
      <div className="flex items-center gap-3 md:gap-4 mb-4 md:mb-8">
        <CreditCard className="text-primary w-4 h-4 md:w-5 md:h-5" />
        <h3 className="text-[10px] md:text-xs font-black tracking-[0.3em] md:tracking-[0.4em] uppercase text-secondary">
          Método de Pago
        </h3>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-2 md:gap-4">
        <div
          onClick={() => onSelect('card')}
          className={optionClass(selectedMethod === 'card')}
        >
          <div className="flex justify-between items-center shrink-0 md:w-full">
            <CreditCard
              className={`w-5 h-5 md:w-6 md:h-6 ${
                selectedMethod === 'card' ? 'text-primary' : 'text-secondary/40'
              }`}
            />
            {selectedMethod === 'card' && (
              <CheckCircle2 className="hidden md:block w-4 h-4 text-primary" />
            )}
          </div>
          <div className="min-w-0 flex-1 md:flex-none">
            <p className="text-[10px] font-black uppercase tracking-widest text-secondary">
              Tarjeta Bancaria
            </p>
            <p className="text-[9px] text-secondary/40 uppercase tracking-tighter mt-0.5 md:mt-1">
              Visa, Mastercard, Maestro
            </p>
          </div>
          {selectedMethod === 'card' && (
            <CheckCircle2 className="md:hidden w-4 h-4 text-primary shrink-0" />
          )}
        </div>

        <div
          onClick={() => onSelect('bizum')}
          className={optionClass(selectedMethod === 'bizum')}
        >
          <div className="flex justify-between items-center shrink-0 md:w-full">
            <div
              className={`w-6 h-6 flex items-center justify-center font-black text-xs rounded-full border-2 ${
                selectedMethod === 'bizum'
                  ? 'bg-primary border-primary text-white'
                  : 'border-secondary/20 text-secondary/40'
              }`}
            >
              B
            </div>
            {selectedMethod === 'bizum' && (
              <CheckCircle2 className="hidden md:block w-4 h-4 text-primary" />
            )}
          </div>
          <div className="min-w-0 flex-1 md:flex-none">
            <p className="text-[10px] font-black uppercase tracking-widest text-secondary">
              Bizum
            </p>
            <p className="text-[9px] text-secondary/40 uppercase tracking-tighter mt-0.5 md:mt-1">
              Pago instantáneo con tu móvil
            </p>
          </div>
          {selectedMethod === 'bizum' && (
            <CheckCircle2 className="md:hidden w-4 h-4 text-primary shrink-0" />
          )}
        </div>
      </div>

      <div className="mt-4 md:mt-8 pt-4 md:pt-8 border-t border-secondary/5">
        <p className="text-[9px] md:text-[10px] text-secondary/40 font-medium italic leading-relaxed">
          Al hacer clic en el botón de pago, serás redirigido a la pasarela segura de{' '}
          <strong className="font-bold not-italic text-secondary/70">Redsys</strong> para completar
          la transacción mediante {selectedMethod === 'card' ? 'tarjeta' : 'Bizum'}.
        </p>
      </div>
    </section>
  );
};
