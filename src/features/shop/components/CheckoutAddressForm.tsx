import React, { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { SHIPPING_PROVINCES, CITIES_BY_PROVINCE } from "@/constants/locations";

interface CheckoutAddressFormProps {
  formData: {
    email?: string;
    phone?: string;
    name: string;
    surname: string;
    zip: string;
    province: string;
    city: string;
    address: string;
    floor: string;
    door: string;
    stair: string;
  };
  setFormData: React.Dispatch<React.SetStateAction<any>>;
  isLocating: boolean;
  onProvinceChange: (province: string) => void;
  onCityChange: (city: string) => void;
  isAuthenticated: boolean;
  saveToAccount: boolean;
  setSaveToAccount: (save: boolean) => void;
  hasAddresses: boolean;
  requireGuestContact?: boolean;
  /** Localidades sugeridas para el CP actual (si hay varias). */
  zipMunicipalities?: string[];
  /** Tipo de envío: oculta campos innecesarios en local / punto Nacex. */
  shippingOption?: 'home' | 'local' | 'nacex_point';
  /** Contenido justo debajo del CP (p. ej. selector de punto Nacex). */
  afterZip?: React.ReactNode;
}

const fieldClass =
  'w-full bg-gray-50 border border-gray-200 px-3 py-2.5 md:px-6 md:py-4 text-xs md:text-sm font-bold focus:border-primary outline-none text-secondary';

/** Chrome suele guardar un único «nombre completo»; lo repartimos en nombre + apellidos. */
function splitFullName(full: string): { name: string; surname: string } {
  const parts = full.trim().split(/\s+/).filter(Boolean);
  if (parts.length <= 1) return { name: full.trim(), surname: '' };
  return { name: parts[0], surname: parts.slice(1).join(' ') };
}

function isMultiWord(value: string): boolean {
  return value.trim().split(/\s+/).filter(Boolean).length >= 2;
}

/**
 * Reconciliá nombre/apellidos tras autofill.
 * Chrome a menudo pega el mismo nombre completo en ambos campos.
 */
function reconcileNameFields(
  prev: { name: string; surname: string },
  source: 'name' | 'surname',
  raw: string,
): { name: string; surname: string } {
  const value = raw.trim();
  const prevName = prev.name.trim();
  const prevSurname = prev.surname.trim();

  if (source === 'name') {
    // Nombre completo en el campo nombre (y apellido vacío, igual o duplicado)
    if (
      isMultiWord(value) &&
      (!prevSurname || prevSurname === value || prevSurname === prevName)
    ) {
      return splitFullName(value);
    }
    // Ya partimos apellidos: quitar el sufijo del campo nombre
    if (
      isMultiWord(value) &&
      prevSurname &&
      value.toLowerCase().endsWith(` ${prevSurname.toLowerCase()}`)
    ) {
      return { name: value.slice(0, value.length - prevSurname.length).trim(), surname: prevSurname };
    }
    return { name: raw, surname: prev.surname };
  }

  // source === 'surname'
  // Mismo completo en ambos, o solo en apellidos
  if (isMultiWord(value) && (!prevName || prevName === value)) {
    return splitFullName(value);
  }
  // Apellidos traen "Nombre Apellido…" y nombre ya tiene "Nombre"
  if (prevName && value.toLowerCase().startsWith(`${prevName.toLowerCase()} `)) {
    return { name: prev.name, surname: value.slice(prevName.length).trim() };
  }
  return { name: prev.name, surname: raw };
}

export const CheckoutAddressForm: React.FC<CheckoutAddressFormProps> = ({
  formData,
  setFormData,
  isLocating,
  onProvinceChange,
  onCityChange,
  isAuthenticated,
  saveToAccount,
  setSaveToAccount,
  hasAddresses,
  requireGuestContact = false,
  zipMunicipalities = [],
  shippingOption = 'home',
  afterZip,
}) => {
  const [customCityMode, setCustomCityMode] = useState(false);

  const patchField = (patch: Record<string, string>) => {
    setFormData((prev: CheckoutAddressFormProps['formData']) => ({ ...prev, ...patch }));
  };

  const handleNameInput = (raw: string) => {
    setFormData((prev: CheckoutAddressFormProps['formData']) => ({
      ...prev,
      ...reconcileNameFields(prev, 'name', raw),
    }));
  };

  const handleSurnameInput = (raw: string) => {
    setFormData((prev: CheckoutAddressFormProps['formData']) => ({
      ...prev,
      ...reconcileNameFields(prev, 'surname', raw),
    }));
  };

  // Red de seguridad: si ambos quedan con el mismo nombre completo, partirlos
  useEffect(() => {
    const n = formData.name.trim();
    const s = formData.surname.trim();
    if (!n || !s || n !== s || !isMultiWord(n)) return;
    const split = splitFullName(n);
    if (split.name === n && split.surname === s) return;
    setFormData((prev: CheckoutAddressFormProps['formData']) => ({
      ...prev,
      ...split,
    }));
  }, [formData.name, formData.surname, setFormData]);

  const needsFullAddress =
    shippingOption === 'home' || shippingOption === 'local' || shippingOption === 'nacex_point';
  const needsZip = needsFullAddress;

  const provinceCities =
    formData.province && CITIES_BY_PROVINCE[formData.province]
      ? CITIES_BY_PROVINCE[formData.province]
      : [];

  /** CP con varias localidades o lista por provincia: select nativo (el datalist no abre bien al pulsar la flecha). */
  const useCitySelect =
    zipMunicipalities.length > 1 ||
    (zipMunicipalities.length === 0 && provinceCities.length > 0);

  const citySelectOptions =
    zipMunicipalities.length > 0 ? zipMunicipalities : provinceCities;

  // Al cambiar provincia/CP, volver al listado (salvo ciudad ya escrita fuera de la lista)
  useEffect(() => {
    setCustomCityMode(false);
  }, [formData.province, formData.zip]);

  const showCityTextInput =
    !useCitySelect ||
    customCityMode ||
    (!!formData.city.trim() &&
      formData.city !== 'otra' &&
      !citySelectOptions.includes(formData.city));

  const title =
    shippingOption === 'local' || shippingOption === 'nacex_point'
      ? requireGuestContact
        ? 'Contacto y dirección de facturación'
        : 'Dirección de facturación'
      : requireGuestContact
        ? 'Tus datos de contacto y envío'
        : 'Dirección de Envío';

  return (
    <section>
      <h3 className="text-[10px] md:text-xs font-black tracking-[0.3em] md:tracking-[0.4em] uppercase text-primary mb-3 md:mb-8">
        {title}
      </h3>
      <div className="grid grid-cols-2 gap-2 md:gap-6">
        {requireGuestContact && (
          <>
            <input
              type="email"
              id="checkout-email"
              name="email"
              placeholder="EMAIL *"
              required
              autoComplete="shipping email"
              className={`col-span-2 ${fieldClass}`}
              value={formData.email || ''}
              onChange={(e) => patchField({ email: e.target.value })}
              onInput={(e) => patchField({ email: (e.target as HTMLInputElement).value })}
            />
            <input
              type="tel"
              id="checkout-tel"
              name="tel"
              placeholder="TELÉFONO *"
              required
              autoComplete="shipping tel"
              className={`col-span-2 ${fieldClass}`}
              value={formData.phone || ''}
              onChange={(e) => patchField({ phone: e.target.value.replace(/[^\d+\s]/g, '') })}
              onInput={(e) =>
                patchField({
                  phone: (e.target as HTMLInputElement).value.replace(/[^\d+\s]/g, ''),
                })
              }
            />
          </>
        )}
        {/*
          Chrome guarda un solo «Name». Solo el campo nombre recibe autofill (shipping name);
          apellidos va en off para que no duplique el completo en ambos.
        */}
        <input
          type="text"
          id="checkout-name"
          name="name"
          autoComplete="shipping name"
          placeholder="NOMBRE *"
          required
          className={fieldClass}
          value={formData.name}
          onChange={(e) => handleNameInput(e.target.value)}
          onInput={(e) => handleNameInput((e.target as HTMLInputElement).value)}
          onBlur={(e) => handleNameInput(e.target.value)}
        />
        <input
          type="text"
          id="checkout-surname"
          name="surname"
          autoComplete="off"
          placeholder="APELLIDOS *"
          required
          className={fieldClass}
          value={formData.surname}
          onChange={(e) => handleSurnameInput(e.target.value)}
          onInput={(e) => handleSurnameInput((e.target as HTMLInputElement).value)}
        />

        {needsZip && (
          <div
            className={`col-span-2 relative ${
              afterZip ? 'grid grid-cols-[minmax(0,7.5rem)_1fr] md:grid-cols-[minmax(0,9rem)_1fr] gap-2 md:gap-3' : ''
            }`}
          >
            <div className="relative min-w-0">
              <input
                type="text"
                id="checkout-zip"
                name="postal-code"
                inputMode="numeric"
                placeholder="CÓDIGO POSTAL *"
                required
                maxLength={5}
                autoComplete="shipping postal-code"
                className={fieldClass}
                value={formData.zip}
                onChange={(e) => patchField({ zip: e.target.value.replace(/\D/g, '') })}
                onInput={(e) =>
                  patchField({ zip: (e.target as HTMLInputElement).value.replace(/\D/g, '') })
                }
              />
              {isLocating && (
                <Loader2 className="w-4 h-4 animate-spin text-primary absolute right-3 md:right-4 top-1/2 -translate-y-1/2" />
              )}
            </div>
            {afterZip}
          </div>
        )}

        {needsFullAddress && (
          <>
            <div className="relative">
              <select
                id="checkout-province"
                name="address-level1"
                required
                autoComplete="shipping address-level1"
                className={`${fieldClass} appearance-none`}
                value={formData.province}
                onChange={(e) => {
                  setCustomCityMode(false);
                  onProvinceChange(e.target.value);
                }}
              >
                <option value="" disabled>
                  PROVINCIA *
                </option>
                {SHIPPING_PROVINCES.map((prov) => (
                  <option key={prov} value={prov}>
                    {prov}
                  </option>
                ))}
              </select>
            </div>

            <div className="relative space-y-1">
              {showCityTextInput ? (
                <>
                  <input
                    type="text"
                    id="checkout-city"
                    name="address-level2"
                    placeholder="CIUDAD / LOCALIDAD *"
                    required
                    autoFocus={customCityMode}
                    autoComplete="shipping address-level2"
                    className={fieldClass}
                    value={formData.city === 'otra' ? '' : formData.city}
                    onChange={(e) => onCityChange(e.target.value)}
                  />
                  {useCitySelect && (
                    <button
                      type="button"
                      onClick={() => {
                        setCustomCityMode(false);
                        onCityChange('');
                      }}
                      className="text-[10px] font-bold tracking-wide text-secondary/50 uppercase hover:text-primary transition-colors px-1"
                    >
                      Elegir de la lista
                    </button>
                  )}
                </>
              ) : (
                <select
                  id="checkout-city"
                  name="address-level2"
                  required
                  autoComplete="shipping address-level2"
                  className={`${fieldClass} appearance-none`}
                  value={formData.city}
                  onChange={(e) => {
                    const value = e.target.value;
                    if (value === 'otra') {
                      setCustomCityMode(true);
                      onCityChange('');
                      return;
                    }
                    setCustomCityMode(false);
                    onCityChange(value);
                  }}
                >
                  <option value="" disabled>
                    {zipMunicipalities.length > 1 ? 'LOCALIDAD *' : 'CIUDAD *'}
                  </option>
                  {citySelectOptions.map((city) => (
                    <option key={city} value={city}>
                      {city}
                    </option>
                  ))}
                  <option value="otra">OTRA...</option>
                </select>
              )}
              {zipMunicipalities.length > 1 && !showCityTextInput && (
                <p className="text-[9px] md:text-[10px] text-secondary/60 font-bold uppercase tracking-wide px-1">
                  Este CP tiene varias localidades: elige la correcta.
                </p>
              )}
            </div>

            <input
              type="text"
              id="checkout-address"
              name="street-address"
              autoComplete="shipping street-address"
              placeholder="DIRECCIÓN (CALLE Y NÚMERO) *"
              required
              className={`col-span-2 ${fieldClass}`}
              value={formData.address}
              onChange={(e) => patchField({ address: e.target.value })}
              onInput={(e) => patchField({ address: (e.target as HTMLInputElement).value })}
            />

            <div className="grid grid-cols-3 gap-2 md:gap-4 col-span-2">
              <input
                type="text"
                name="address-line2"
                autoComplete="shipping address-line2"
                placeholder="PISO"
                className="bg-gray-50 border border-gray-200 px-2 py-2 md:px-6 md:py-3 text-[10px] md:text-xs font-bold focus:border-primary outline-none text-secondary"
                value={formData.floor}
                onChange={(e) => patchField({ floor: e.target.value })}
              />
              <input
                type="text"
                autoComplete="off"
                placeholder="PUERTA"
                className="bg-gray-50 border border-gray-200 px-2 py-2 md:px-6 md:py-3 text-[10px] md:text-xs font-bold focus:border-primary outline-none text-secondary"
                value={formData.door}
                onChange={(e) => patchField({ door: e.target.value })}
              />
              <input
                type="text"
                autoComplete="off"
                placeholder="ESC."
                className="bg-gray-50 border border-gray-200 px-2 py-2 md:px-6 md:py-3 text-[10px] md:text-xs font-bold focus:border-primary outline-none text-secondary"
                value={formData.stair}
                onChange={(e) => patchField({ stair: e.target.value })}
              />
            </div>
          </>
        )}
      </div>
      {isAuthenticated && needsFullAddress && (
        <div className="mt-3 md:mt-6 flex items-center gap-3 p-3 md:p-4 bg-primary/5 border border-primary/10 rounded-xl">
          <input
            type="checkbox"
            id="save-addr"
            checked={saveToAccount}
            onChange={(e) => setSaveToAccount(e.target.checked)}
            className="w-4 h-4 rounded border-white/10 bg-white/5 text-primary focus:ring-primary/20"
          />
          <label
            htmlFor="save-addr"
            className="text-[9px] md:text-[10px] font-black uppercase tracking-widest text-secondary cursor-pointer"
          >
            {hasAddresses
              ? 'Guardar esta dirección en mi cuenta para futuros pedidos'
              : 'Guardar esta dirección para mis próximos pedidos'}
          </label>
        </div>
      )}
    </section>
  );
};
