import { useState, useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useCartStore } from "@/store/useCartStore";
import { getDiscountedLineTotal } from '@/lib/cartDiscount';
import { useAuthStore } from "@/store/useAuthStore";
import { api } from "@/lib/api";
import {
  CITIES_BY_PROVINCE,
  isNonPeninsularProvince,
  isNonPeninsularZip,
} from "@/constants/locations";
import {
  fetchRedsysParameters,
  getRedsysCallbackOrigin,
  savePendingPaymentOrder,
  REDSYS_URL_TEST,
  REDSYS_URL_PROD,
} from "@/lib/redsys";
import { saveGoogleCustomerReviewsPending } from '@/lib/googleCustomerReviews';
import type { Address } from '@/types';

export const SHIPPING_FLAT_RATE = 5.5;
export const FREE_SHIPPING_THRESHOLD = 50;

export const useCheckoutForm = () => {
  const {
    items,
    subtotal: cartSubtotal,
    discountAmount,
    total: cartTotal,
    appliedDiscount,
    openModal,
  } = useCartStore();

  const mapOrderItems = () =>
    items.map((item) => {
      const line = getDiscountedLineTotal(item, appliedDiscount);
      const unitOriginal = item.price;
      const lineDiscount = line.hasDiscount
        ? Math.round((line.original - line.discounted) * 100) / 100
        : 0;
      const unitFinal = Math.round((line.discounted / item.quantity) * 100) / 100;
      return {
        product_id: item.product_id,
        name: item.name,
        quantity: item.quantity,
        unit_price_original: unitOriginal,
        price: unitFinal,
        line_discount: lineDiscount,
        size: item.selectedVariant.size,
        color: item.selectedVariant.color ?? null,
        variant_id: item.selectedVariant.variant_id,
        image_url: item.images?.[0] || '',
      };
    });
  const { user, isAuthenticated, updateUser } = useAuthStore();
  const queryClient = useQueryClient();

  const [selectedAddressId, setSelectedAddressId] = useState<number | 'new'>(
    user?.addresses?.find(a => a.isDefault)?.shipping_address_id || (user?.addresses?.length ? user.addresses[0].shipping_address_id! : 'new')
  );
  const [saveToAccount, setSaveToAccount] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState<'card' | 'bizum'>('card');
  const [showSuccessModal, setShowSuccessModal] = useState(false);
  const [shippingOption, setShippingOption] = useState<'home' | 'local' | 'nacex_point'>('home');
  const [selectedNacexPoint, setSelectedNacexPoint] = useState<any>(null);
  const [isChangingAddress, setIsChangingAddress] = useState(false);

  const [formData, setFormData] = useState({
    email: '',
    phone: '',
    name: '',
    surname: '',
    address: '',
    floor: '',
    door: '',
    stair: '',
    province: '',
    city: '',
    zip: '',
    location_id: undefined as number | undefined
  });

  const [isLocating, setIsLocating] = useState(false);
  const [zipMunicipalities, setZipMunicipalities] = useState<string[]>([]);

  // Zip Code Autocomplete Logic
  useEffect(() => {
    const fetchLocation = async () => {
      if (formData.zip.length !== 5) {
        setZipMunicipalities([]);
        return;
      }

      // Recogida local: la dirección es de facturación; se admite extrapeninsular.
      const enforcePeninsularShipping = shippingOption !== 'local';

      if (enforcePeninsularShipping && isNonPeninsularZip(formData.zip)) {
        setZipMunicipalities([]);
        setFormData((prev) => ({
          ...prev,
          province: '',
          city: '',
          location_id: undefined,
        }));
        openModal({
          title: 'Envío no disponible',
          message:
            'De momento solo realizamos envíos a la península. Baleares, Canarias, Ceuta y Melilla no están disponibles.',
          type: 'warning',
        });
        return;
      }

      setIsLocating(true);
      try {
        const result = await api.locations.getByZip(formData.zip);
        if (result) {
          if (enforcePeninsularShipping && isNonPeninsularProvince(result.province)) {
            setZipMunicipalities([]);
            setFormData((prev) => ({
              ...prev,
              province: '',
              city: '',
              location_id: undefined,
            }));
            openModal({
              title: 'Envío no disponible',
              message:
                'De momento solo realizamos envíos a la península. Baleares, Canarias, Ceuta y Melilla no están disponibles.',
              type: 'warning',
            });
            return;
          }
          const municipalities =
            result.municipalities?.length
              ? result.municipalities
              : result.city
                ? [result.city]
                : [];
          setZipMunicipalities(municipalities);
          setFormData((prev) => ({
            ...prev,
            province: result.province || prev.province,
            location_id: result.id,
            city:
              municipalities.length === 1
                ? municipalities[0]
                : municipalities.includes(prev.city)
                  ? prev.city
                  : '',
          }));
        } else {
          setZipMunicipalities([]);
        }
      } catch (error) {
        console.error('Location fetch error:', error);
        setZipMunicipalities([]);
      } finally {
        setIsLocating(false);
      }
    };
    fetchLocation();
  }, [formData.zip, shippingOption]);

  // Sync with Auth User
  useEffect(() => {
    if (isAuthenticated && user) {
      setFormData(prev => ({
        ...prev,
        email: user.email,
        phone: user.phone || prev.phone,
        name: user.name,
        surname: user.surname || '',
      }));
      
      if (selectedAddressId !== 'new' && user.addresses) {
        const addr = user.addresses.find(a => a.shipping_address_id === selectedAddressId);
        if (addr) {
          setFormData({
            email: user.email,
            phone: user.phone || '',
            name: user.name,
            surname: user.surname || '',
            address: addr.street,
            floor: addr.floor || '',
            door: addr.door || '',
            stair: addr.stair || '',
            province: addr.province || '',
            city: addr.city,
            zip: addr.zip,
            location_id: addr.location_id
          });
        }
      }
    }
  }, [isAuthenticated, user, selectedAddressId]);

  const getShippingCost = () => {
    if (shippingOption === 'local') return 0;
    // Envío gratis a partir de FREE_SHIPPING_THRESHOLD (total con descuentos aplicados)
    if (cartTotal >= FREE_SHIPPING_THRESHOLD) return 0;
    // Domicilio y Punto Nacex comparten tarifa
    if (shippingOption === 'home') return SHIPPING_FLAT_RATE;
    if (shippingOption === 'nacex_point') return SHIPPING_FLAT_RATE;
    return 0;
  };

  const handleProvinceChange = (newProv: string) => {
    setZipMunicipalities([]);
    setFormData({
      ...formData,
      province: newProv,
      city: '',
      zip: '',
      location_id: undefined
    });
  };

  const handleCityChange = (newCity: string) => {
    if (newCity === 'otra') {
      setFormData({ ...formData, city: '' });
      return;
    }

    let detectedProv = formData.province;
    if (!detectedProv) {
      for (const [prov, cities] of Object.entries(CITIES_BY_PROVINCE)) {
        if ((cities as string[]).includes(newCity)) {
          detectedProv = prov;
          break;
        }
      }
    }

    setFormData({
      ...formData,
      city: newCity,
      province: detectedProv
    });
  };

  const validateCheckoutContact = (): boolean => {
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
          message: 'Indica un teléfono de contacto (mínimo 9 dígitos) para el envío.',
          type: 'warning',
        });
        return false;
      }
    }

    // Domicilio, local o punto Nacex: dirección completa (envío o facturación)
    if (
      shippingOption === 'home' ||
      shippingOption === 'local' ||
      shippingOption === 'nacex_point'
    ) {
      const forBilling = shippingOption === 'local' || shippingOption === 'nacex_point';
      if (!formData.zip?.trim() || formData.zip.replace(/\D/g, '').length !== 5) {
        openModal({
          title: 'Código postal obligatorio',
          message: 'Indica un código postal válido de 5 dígitos.',
          type: 'warning',
        });
        return false;
      }
      // Local: facturación puede ser extrapeninsular. Domicilio y punto Nacex: solo península.
      if (
        shippingOption !== 'local' &&
        (isNonPeninsularZip(formData.zip) || isNonPeninsularProvince(formData.province))
      ) {
        openModal({
          title: 'Envío no disponible',
          message:
            'De momento solo realizamos envíos a la península. Baleares, Canarias, Ceuta y Melilla no están disponibles.',
          type: 'warning',
        });
        return false;
      }
      if (!formData.province?.trim()) {
        openModal({
          title: 'Provincia obligatoria',
          message: forBilling
            ? 'Selecciona la provincia de facturación.'
            : 'Selecciona la provincia de envío.',
          type: 'warning',
        });
        return false;
      }
      if (!formData.city?.trim() || formData.city === 'otra') {
        openModal({
          title: 'Ciudad obligatoria',
          message: forBilling
            ? 'Indica la ciudad o localidad de facturación.'
            : 'Indica la ciudad o localidad de envío.',
          type: 'warning',
        });
        return false;
      }
      if (!formData.address?.trim()) {
        openModal({
          title: 'Dirección obligatoria',
          message: forBilling
            ? 'Indica la calle y el número para la factura.'
            : 'Indica la calle y el número para el envío a domicilio.',
          type: 'warning',
        });
        return false;
      }
    }

    return true;
  };

  const guestContactFields = () =>
    !isAuthenticated
      ? {
          guest_name: formData.name.trim(),
          guest_surname: formData.surname.trim(),
          guest_phone: formData.phone.replace(/\D/g, ''),
        }
      : {};

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!validateCheckoutContact()) return;
    setIsSubmitting(true);
    if (shippingOption === 'nacex_point' && !selectedNacexPoint) {
      openModal({
        title: 'Selecciona un Punto Nacex',
        message: 'Por favor, selecciona un Punto Nacex Shop para continuar con el pedido.',
        type: 'warning'
      });
      setIsSubmitting(false);
      return;
    }

    const shippingCost = getShippingCost();
    const finalTotal = cartTotal + shippingCost;
    const selectedAddress = user?.addresses?.find(a => a.shipping_address_id === selectedAddressId);
    let shippingAddressId = selectedAddress?.shipping_address_id || null;

    if (isAuthenticated && user && selectedAddressId === 'new' && saveToAccount) {
      const newAddress: Address = {
        type: `Dirección ${(user.addresses?.length || 0) + 1}`,
        street: formData.address,
        floor: formData.floor,
        door: formData.door,
        stair: formData.stair,
        province: formData.province,
        city: formData.city,
        zip: formData.zip,
        location_id: formData.location_id,
        isDefault: !user.addresses?.length
      };
      
      try {
        const updatedUser = await api.customers.update(user.customer_id, { 
          addresses: [...(user.addresses || []), newAddress], 
          surname: formData.surname 
        });
        updateUser(updatedUser);
        const savedAddr = updatedUser.addresses?.find(a => a.street === newAddress.street && a.zip === newAddress.zip);
        shippingAddressId = savedAddr?.shipping_address_id || null;
      } catch (error) {
        console.error('Error saving address:', error);
      }
    }

    const orderData: any = {
      customer_id: user?.customer_id,
      subtotal: cartSubtotal,
      discount_amount: discountAmount,
      discount_code: appliedDiscount?.code ?? null,
      total_amount: finalTotal,
      order_status: 'Pending',
      payment_method: paymentMethod === 'card' ? 'Redsys (Tarjeta)' : 'Redsys (Bizum)',
      carrier: shippingOption === 'nacex_point' && selectedNacexPoint 
        ? `Nacex Point [${selectedNacexPoint.id}]: ${selectedNacexPoint.name} (${selectedNacexPoint.address})` 
        : shippingOption,
      shipping_address_id: shippingAddressId,
      shipping_city: formData.city,
      shipping_province: formData.province,
      shipping_zip: formData.zip,
      shipping_street: formData.address,
      shipping_floor: formData.floor,
      shipping_door: formData.door,
      shipping_stair: formData.stair,
      customer_email: (user?.email || formData.email).toLowerCase().trim(),
      ...guestContactFields(),
      tax_amount: 0,
      shipping_cost: shippingCost,
      items: mapOrderItems(),
      payment_status: 'pending',
    };

    try {
      const createdOrder = await api.orders.create(orderData);
      queryClient.invalidateQueries({ queryKey: ['orders', user?.email] });

      // Aviso al admin si este email ya tiene otros intentos sin pagar (fire-and-forget).
      void fetch('/api/notify-admin-order', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'check-unpaid', orderId: createdOrder.order_id }),
      }).catch((err) => {
        console.warn('[checkout] check-unpaid falló (no bloquea el pago):', err);
      });

      const callbackOrigin = getRedsysCallbackOrigin();
      const redsysParams = await fetchRedsysParameters(
        createdOrder.order_id,
        finalTotal,
        {
          urlOk: `${callbackOrigin}/api/redsys/return-ok`,
          urlKo: `${callbackOrigin}/api/redsys/return-ko`,
          urlNotification: `${callbackOrigin}/api/webhooks/redsys`, 
          productDescription: `Pedido #${createdOrder.order_id.split('-')[0].toUpperCase()}`,
          paymentMethod: paymentMethod
        }
      );

      savePendingPaymentOrder(createdOrder.order_id);
      saveGoogleCustomerReviewsPending({
        orderId: createdOrder.order_id,
        email: orderData.customer_email,
      });

      const form = document.createElement('form');
      form.method = 'POST';
      form.action = import.meta.env.PROD ? REDSYS_URL_PROD : REDSYS_URL_TEST;
      
      Object.entries(redsysParams).forEach(([key, value]) => {
        const input = document.createElement('input');
        input.type = 'hidden';
        input.name = key;
        input.value = value as string;
        form.appendChild(input);
      });
      
      document.body.appendChild(form);
      form.submit();
      
    } catch (error: any) {
      console.error('Error creating order:', error);
      const detail =
        error?.message ||
        error?.error_description ||
        (typeof error === 'string' ? error : null);
      openModal({
        title: 'Error en el pago',
        message: detail
          ? `No se pudo crear el pedido: ${detail}`
          : 'Hubo un error al procesar el pago. Por favor, inténtalo de nuevo.',
        type: 'warning'
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  return {
    items,
    cartTotal,
    cartSubtotal,
    discountAmount,
    appliedDiscount,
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
    selectedPoint: selectedNacexPoint?.name || '',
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
    setShowSuccessModal,
    shippingCost: getShippingCost(),
    freeShipping: cartTotal >= FREE_SHIPPING_THRESHOLD,
    finalTotal: cartTotal + getShippingCost(),
    handleProvinceChange,
    handleCityChange,
    handleSubmit,
    openModal
  };
};
