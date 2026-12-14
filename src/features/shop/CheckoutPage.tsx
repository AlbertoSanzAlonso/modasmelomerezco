import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Button } from "@/components/ui/Button";
import { formatEur } from '@/lib/productOffer';
import { useCartStore } from "@/store/useCartStore";

// Hooks
import { useCheckoutForm } from './hooks/useCheckoutForm';

// Components
import { CheckoutSummary } from './components/CheckoutSummary';
import { ShippingMethodSelector } from './components/ShippingMethodSelector';
import { PaymentMethodSelector } from './components/PaymentMethodSelector';
import { CheckoutAddressForm } from './components/CheckoutAddressForm';
import { CheckoutAddressSelector } from './components/checkout/CheckoutAddressSelector';
import { CheckoutSuccessModal } from './components/checkout/CheckoutSuccessModal';
import { CheckoutLoginPrompt } from './components/checkout/CheckoutLoginPrompt';
import { NacexPointSelector } from './components/NacexPointSelector';
import { CartDiscountField } from '@/components/shop/CartDiscountField';

const STEPS = [
  { id: 1, label: 'Envío' },
  { id: 2, label: 'Datos' },
  { id: 3, label: 'Pago' },
] as const;

const STORE_PATH = '/categoria/ropa';

const CheckoutPage = () => {
  const navigate = useNavigate();
  const [step, setStep] = useState(1);
  /** Evita que el tap de «Continuar» dispare «Pagar» al cambiar de paso (mismo sitio en pantalla). */
  const [paymentReady, setPaymentReady] = useState(false);
  const {
    items,
    cartTotal,
    cartSubtotal,
    discountAmount,
    user,
    isAuthenticated,
    formData,
    setFormData,
    selectedAddressId,
    setSelectedAddressId,
    isChangingAddress,
    setIsChangingAddress,
    shippingOption,
    setShippingOption,
    selectedPoint,
    selectedNacexPoint,
    setSelectedNacexPoint,
    paymentMethod,
    setPaymentMethod,
    isSubmitting,
    isLocating,
    zipMunicipalities,
    saveToAccount,
    setSaveToAccount,
    showSuccessModal,
    shippingCost,
    freeShipping,
    finalTotal,
    handleProvinceChange,
    handleCityChange,
    handleSubmit,
    openModal
  } = useCheckoutForm();

  const needsAddressForm =
    selectedAddressId === 'new' || !user?.addresses?.length;
  const needsBillingOrShippingAddress =
    shippingOption === 'home' || shippingOption === 'local';

  // Si el cliente vacía el carrito en checkout, avisar y volver a la tienda
  useEffect(() => {
    if (showSuccessModal) return;

    let cancelled = false;

    const redirectIfEmpty = () => {
      if (cancelled) return;
      if (useCartStore.getState().items.length > 0) return;

      useCartStore.getState().setIsCartOpen(false);
      openModal({
        title: 'Carrito vacío',
        message: 'No tienes ningún artículo en el carrito. Vuelve a la tienda para seguir comprando.',
        type: 'info',
        actionLabel: 'Volver a la tienda',
      });
      navigate(STORE_PATH, { replace: true });
    };

    if (useCartStore.persist.hasHydrated()) {
      redirectIfEmpty();
      return () => {
        cancelled = true;
      };
    }

    const unsub = useCartStore.persist.onFinishHydration(() => {
      redirectIfEmpty();
    });
    return () => {
      cancelled = true;
      unsub();
    };
  }, [items.length, showSuccessModal, navigate, openModal]);

  // Redsys Error Notification
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('payment') === 'error') {
      openModal({
        title: 'Error en el pago',
        message: 'No se pudo completar la transacción. Por favor, inténtalo de nuevo con otro método o revisa los datos.',
        type: 'warning'
      });
      window.history.replaceState({}, '', window.location.pathname);
    }
  }, [openModal]);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [step]);

  useEffect(() => {
    if (step !== 3) {
      setPaymentReady(false);
      return;
    }
    setPaymentReady(false);
    const timer = window.setTimeout(() => setPaymentReady(true), 450);
    return () => window.clearTimeout(timer);
  }, [step]);

  const validateStep2 = (): boolean => {
    if (!isAuthenticated) {
      if (!formData.email?.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(formData.email.trim())) {
        openModal({
          title: 'Email obligatorio',
          message: 'Indica un email válido para confirmar el pedido y el envío.',
          type: 'warning',
        });
        return false;
      }
      if (!formData.name?.trim()) {
        openModal({ title: 'Nombre obligatorio', message: 'Indica tu nombre.', type: 'warning' });
        return false;
      }
      const phoneDigits = (formData.phone || '').replace(/\D/g, '');
      if (phoneDigits.length < 9) {
        openModal({
          title: 'Teléfono obligatorio',
          message: 'Indica un teléfono de contacto (mínimo 9 dígitos).',
          type: 'warning',
        });
        return false;
      }
    }

    const requiresZip =
      shippingOption === 'nacex_point' ||
      (needsBillingOrShippingAddress && (needsAddressForm || isAuthenticated));

    if (requiresZip) {
      if (!formData.zip?.trim() || formData.zip.replace(/\D/g, '').length !== 5) {
        openModal({
          title: 'Código postal obligatorio',
          message: 'Indica un código postal válido de 5 dígitos.',
          type: 'warning',
        });
        return false;
      }
    }

    if (needsBillingOrShippingAddress && (needsAddressForm || isAuthenticated)) {
      if (
        !formData.province?.trim() ||
        !formData.city?.trim() ||
        formData.city === 'otra' ||
        !formData.address?.trim()
      ) {
        openModal({
          title: 'Dirección incompleta',
          message:
            shippingOption === 'local'
              ? 'Completa provincia, ciudad y dirección para la factura.'
              : 'Completa provincia, ciudad y dirección para el envío a domicilio.',
          type: 'warning',
        });
        return false;
      }
    }

    if (shippingOption === 'nacex_point' && !selectedNacexPoint) {
      openModal({
        title: 'Selecciona un Punto Nacex',
        message: 'Elige un punto de recogida para continuar.',
        type: 'warning',
      });
      return false;
    }

    return true;
  };

  const goNext = () => {
    if (step === 2 && !validateStep2()) return;
    setStep((s) => Math.min(3, s + 1));
  };

  const goBack = () => setStep((s) => Math.max(1, s - 1));

  return (
    <div className="bg-accent min-h-screen pt-4 pb-28 md:pt-10 md:pb-36 lg:pb-32 text-secondary">
      <CheckoutSuccessModal show={showSuccessModal} onNavigate={navigate} />

      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3 md:gap-6 mb-4 md:mb-10 lg:mb-12">
          <h1 className="text-2xl sm:text-3xl md:text-4xl lg:text-5xl font-black tracking-tighter uppercase italic shrink-0">
            Finalizar Pedido
          </h1>

          {/* Indicador de pasos */}
          <nav aria-label="Pasos del pedido" className="w-full md:max-w-md lg:max-w-lg md:ml-auto">
            <ol className="flex items-center gap-1.5 sm:gap-4">
              {STEPS.map((s, index) => {
                const active = step === s.id;
                const done = step > s.id;
                return (
                  <li key={s.id} className="flex items-center gap-1.5 sm:gap-4 flex-1 min-w-0">
                    <button
                      type="button"
                      disabled={s.id > step}
                      onClick={() => s.id < step && setStep(s.id)}
                      className={`flex items-center gap-1.5 sm:gap-2 min-w-0 ${s.id > step ? 'cursor-default' : 'cursor-pointer'}`}
                    >
                      <span
                        className={`shrink-0 w-6 h-6 sm:w-8 sm:h-8 rounded-full flex items-center justify-center text-[9px] sm:text-[10px] font-black ${
                          active
                            ? 'bg-primary text-white'
                            : done
                              ? 'bg-secondary text-white'
                              : 'bg-secondary/10 text-secondary/40'
                        }`}
                      >
                        {s.id}
                      </span>
                      <span
                        className={`truncate text-[9px] sm:text-[10px] font-black uppercase tracking-[0.15em] sm:tracking-[0.2em] ${
                          active ? 'text-secondary' : done ? 'text-secondary/70' : 'text-secondary/30'
                        }`}
                      >
                        {s.label}
                      </span>
                    </button>
                    {index < STEPS.length - 1 && (
                      <div className={`hidden sm:block h-px flex-1 ${done ? 'bg-secondary/40' : 'bg-secondary/10'}`} />
                    )}
                  </li>
                );
              })}
            </ol>
          </nav>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-20">
          <div className="lg:col-span-7 min-w-0">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (step !== 3) {
                  goNext();
                  return;
                }
                if (!paymentReady || isSubmitting) return;
                void handleSubmit(e);
              }}
              className="space-y-4 md:space-y-8"
            >
              {step === 1 && (
                <div className="space-y-3 md:space-y-8 animate-in fade-in duration-300">
                  {!isAuthenticated && <CheckoutLoginPrompt />}
                  <ShippingMethodSelector
                    selectedOption={shippingOption}
                    onSelect={setShippingOption}
                    selectedPoint={selectedPoint}
                    onPointSelect={setSelectedNacexPoint}
                    zipCode={formData.zip}
                    freeShipping={freeShipping}
                    showPointSelector={false}
                    className="mb-0"
                  />
                </div>
              )}

              {step === 2 && (
                <div className="space-y-3 md:space-y-8 animate-in fade-in duration-300">
                  {isAuthenticated &&
                    user?.addresses &&
                    user.addresses.length > 0 &&
                    needsBillingOrShippingAddress && (
                    <CheckoutAddressSelector
                      addresses={user.addresses}
                      selectedAddressId={selectedAddressId}
                      onSelect={setSelectedAddressId}
                      isChanging={isChangingAddress}
                      setIsChanging={setIsChangingAddress}
                      title={
                        shippingOption === 'local'
                          ? 'Dirección de facturación'
                          : 'Dirección de Envío'
                      }
                    />
                  )}

                  {/* Invitados: formulario según envío. Autenticados: si crean dirección (domicilio o factura en local). */}
                  {(!isAuthenticated || (needsBillingOrShippingAddress && needsAddressForm)) && (
                    <CheckoutAddressForm
                      formData={formData}
                      setFormData={setFormData}
                      isLocating={isLocating}
                      zipMunicipalities={zipMunicipalities}
                      onProvinceChange={handleProvinceChange}
                      onCityChange={handleCityChange}
                      isAuthenticated={isAuthenticated}
                      saveToAccount={saveToAccount}
                      setSaveToAccount={setSaveToAccount}
                      hasAddresses={!!user?.addresses?.length}
                      requireGuestContact={!isAuthenticated}
                      shippingOption={shippingOption}
                    />
                  )}

                  {shippingOption === 'nacex_point' && (
                    <>
                      {isAuthenticated && (
                        <div className="relative">
                          <input
                            placeholder="CÓDIGO POSTAL PARA BUSCAR PUNTO *"
                            required
                            maxLength={5}
                            autoComplete="off"
                            className="w-full bg-gray-50 border border-gray-200 px-3 py-2.5 md:px-6 md:py-4 text-xs md:text-sm font-bold focus:border-primary outline-none text-secondary"
                            value={formData.zip}
                            onChange={(e) =>
                              setFormData({
                                ...formData,
                                zip: e.target.value.replace(/\D/g, ''),
                              })
                            }
                          />
                        </div>
                      )}
                      <NacexPointSelector
                        selectedPoint={selectedPoint}
                        onSelect={setSelectedNacexPoint}
                        zipCode={formData.zip}
                      />
                    </>
                  )}

                  {shippingOption === 'local' && (
                    <p className="text-xs md:text-sm text-secondary/60 leading-relaxed">
                      Recogerás el pedido en C/ Sol, 5 · Benalmádena. La dirección anterior se usa para la factura.
                    </p>
                  )}
                </div>
              )}

              {step === 3 && (
                <div className="space-y-3 md:space-y-8 animate-in fade-in duration-300">
                  <PaymentMethodSelector
                    selectedMethod={paymentMethod}
                    onSelect={setPaymentMethod}
                  />
                  {/* Código de descuento: visible en el paso de pago (en móvil no hay sidebar) */}
                  <div className="rounded-xl md:rounded-2xl border border-secondary/10 bg-accent-dark p-3 md:p-6 space-y-3 md:space-y-4">
                    <h3 className="text-[10px] md:text-xs font-black tracking-[0.3em] uppercase text-secondary/50">
                      Código de descuento
                    </h3>
                    <CartDiscountField compact />
                    <div className="lg:hidden space-y-1.5 pt-2 border-t border-secondary/5">
                      {discountAmount > 0 && (
                        <div className="flex justify-between text-[10px] uppercase tracking-widest text-primary">
                          <span>Descuento</span>
                          <span>−{formatEur(discountAmount)}</span>
                        </div>
                      )}
                      <div className="flex justify-between text-[10px] md:text-xs uppercase tracking-widest text-secondary/50">
                        <span>Total</span>
                        <span className="font-black text-secondary text-sm md:text-base tracking-tight normal-case">
                          {formatEur(finalTotal)}
                        </span>
                      </div>
                      <p className="text-[9px] text-secondary/40 uppercase tracking-widest">
                        Envío: {shippingCost === 0 ? 'Gratis' : formatEur(shippingCost)}
                      </p>
                    </div>
                  </div>
                </div>
              )}

              <div className="flex flex-row gap-2 sm:gap-4 pt-1 md:pt-2">
                {step > 1 ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="lg"
                    onClick={goBack}
                    className="flex-1 py-3 md:py-5 text-xs sm:text-sm font-black tracking-widest uppercase"
                  >
                    <ChevronLeft className="w-4 h-4 mr-1" /> Atrás
                  </Button>
                ) : (
                  <div className="hidden sm:block sm:flex-1" />
                )}

                {step < 3 ? (
                  <Button
                    key="checkout-next"
                    type="button"
                    size="lg"
                    onClick={goNext}
                    className="flex-1 py-3 md:py-5 text-xs sm:text-sm font-black tracking-widest uppercase italic"
                  >
                    Continuar <ChevronRight className="w-4 h-4 ml-1" />
                  </Button>
                ) : (
                  <Button
                    key="checkout-pay"
                    type="button"
                    size="lg"
                    disabled={isSubmitting || !paymentReady}
                    onClick={() => {
                      if (!paymentReady || isSubmitting) return;
                      void handleSubmit({ preventDefault() {} } as FormEvent);
                    }}
                    className="flex-1 py-3 md:py-5 text-xs sm:text-sm font-black tracking-[0.15em] sm:tracking-[0.2em] uppercase italic"
                  >
                    {isSubmitting
                      ? 'Procesando...'
                      : !paymentReady
                        ? 'Elige método…'
                        : `Pagar ${formatEur(finalTotal)}`}
                  </Button>
                )}
              </div>
            </form>
          </div>

          <div className="hidden lg:block lg:col-span-5">
            <CheckoutSummary
              items={items}
              cartSubtotal={cartSubtotal}
              discountAmount={discountAmount}
              cartTotal={cartTotal}
              shippingCost={shippingCost}
              finalTotal={finalTotal}
              showDiscountField={step !== 3}
            />
          </div>
        </div>
      </div>
    </div>
  );
};

export default CheckoutPage;
