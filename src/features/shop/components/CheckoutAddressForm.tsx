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
}) => {
  const [customCityMode, setCustomCityMode] = useState(false);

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

  return (
    <section>
      <h3 className="text-xs font-black tracking-[0.4em] uppercase text-primary mb-8">
        {requireGuestContact ? 'Tus datos de contacto y envío' : 'Dirección de Envío'}
      </h3>
      <div className="grid grid-cols-2 gap-6">
        {requireGuestContact && (
          <>
            <input
              type="email"
              placeholder="EMAIL *"
              required
              autoComplete="email"
              className="col-span-2 bg-gray-50 border border-gray-200 px-6 py-4 text-sm font-bold focus:border-primary outline-none text-secondary"
              value={formData.email || ''}
              onChange={(e) => setFormData({ ...formData, email: e.target.value })}
            />
            <input
              type="tel"
              placeholder="TELÉFONO *"
              required
              autoComplete="tel"
              className="col-span-2 bg-gray-50 border border-gray-200 px-6 py-4 text-sm font-bold focus:border-primary outline-none text-secondary"
              value={formData.phone || ''}
              onChange={(e) => setFormData({ ...formData, phone: e.target.value.replace(/[^\d+\s]/g, '') })}
            />
          </>
        )}
        <input 
          placeholder="NOMBRE *" 
          required
          className="bg-gray-50 border border-gray-200 px-6 py-4 text-sm font-bold focus:border-primary outline-none text-secondary"
          value={formData.name}
          onChange={(e) => setFormData({...formData, name: e.target.value})}
        />
        <input 
          placeholder="APELLIDOS *" 
          required
          className="bg-gray-50 border border-gray-200 px-6 py-4 text-sm font-bold focus:border-primary outline-none text-secondary"
          value={formData.surname}
          onChange={(e) => setFormData({...formData, surname: e.target.value})}
        />
        <div className="col-span-2 relative">
          <input 
            placeholder="CÓDIGO POSTAL *" 
            required
            maxLength={5}
            autoComplete="off"
            className="w-full bg-gray-50 border border-gray-200 px-6 py-4 text-sm font-bold focus:border-primary outline-none text-secondary"
            value={formData.zip}
            onChange={(e) => setFormData({...formData, zip: e.target.value.replace(/\D/g, '')})}
          />
          {isLocating && <Loader2 className="w-4 h-4 animate-spin text-primary absolute right-4 top-1/2 -translate-y-1/2" />}
        </div>

        <div className="relative">
          <select
            required
            className="w-full bg-gray-50 border border-gray-200 px-6 py-4 text-sm font-bold focus:border-primary outline-none text-secondary appearance-none"
            value={formData.province}
            onChange={(e) => {
              setCustomCityMode(false);
              onProvinceChange(e.target.value);
            }}
          >
            <option value="" disabled>PROVINCIA *</option>
            {SHIPPING_PROVINCES.map(prov => (
              <option key={prov} value={prov}>{prov}</option>
            ))}
          </select>
        </div>

        <div className="relative space-y-1">
          {showCityTextInput ? (
            <>
              <input
                type="text"
                placeholder="CIUDAD / LOCALIDAD *"
                required
                autoFocus={customCityMode}
                autoComplete="address-level2"
                className="w-full bg-gray-50 border border-gray-200 px-6 py-4 text-sm font-bold focus:border-primary outline-none text-secondary"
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
              required
              autoComplete="address-level2"
              className="w-full bg-gray-50 border border-gray-200 px-6 py-4 text-sm font-bold focus:border-primary outline-none text-secondary appearance-none"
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
            <p className="text-[10px] text-secondary/60 font-bold uppercase tracking-wide px-1">
              Este código postal tiene varias localidades: elige la correcta en el desplegable.
            </p>
          )}
        </div>

        <input 
          placeholder="DIRECCIÓN (CALLE Y NÚMERO) *" 
          required
          className="col-span-2 bg-gray-50 border border-gray-200 px-6 py-4 text-sm font-bold focus:border-primary outline-none text-secondary"
          value={formData.address}
          onChange={(e) => setFormData({...formData, address: e.target.value})}
        />

        <div className="grid grid-cols-3 gap-4 col-span-2">
          <input 
            placeholder="PISO" 
            className="bg-gray-50 border border-gray-200 px-6 py-3 text-xs font-bold focus:border-primary outline-none text-secondary"
            value={formData.floor}
            onChange={(e) => setFormData({...formData, floor: e.target.value})}
          />
          <input 
            placeholder="PUERTA" 
            className="bg-gray-50 border border-gray-200 px-6 py-3 text-xs font-bold focus:border-primary outline-none text-secondary"
            value={formData.door}
            onChange={(e) => setFormData({...formData, door: e.target.value})}
          />
          <input 
            placeholder="ESC." 
            className="bg-gray-50 border border-gray-200 px-6 py-3 text-xs font-bold focus:border-primary outline-none text-secondary"
            value={formData.stair}
            onChange={(e) => setFormData({...formData, stair: e.target.value})}
          />
        </div>
      </div>
      {isAuthenticated && (
          <div className="mt-6 flex items-center gap-3 p-4 bg-primary/5 border border-primary/10 rounded-xl">
            <input 
              type="checkbox" 
              id="save-addr"
              checked={saveToAccount}
              onChange={(e) => setSaveToAccount(e.target.checked)}
              className="w-4 h-4 rounded border-white/10 bg-white/5 text-primary focus:ring-primary/20"
            />
            <label htmlFor="save-addr" className="text-[10px] font-black uppercase tracking-widest text-secondary cursor-pointer">
              {hasAddresses 
                ? 'Guardar esta dirección en mi cuenta para futuros pedidos' 
                : 'Guardar esta dirección para mis próximos pedidos'}
            </label>
          </div>
        )}
    </section>
  );
};
