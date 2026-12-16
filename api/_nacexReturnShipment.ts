/**
 * Expedición Nacex de devolución: origen = cliente/punto, destino = tienda.
 */

const NACEX_WS_URL = 'https://pda.nacex.com/nacex_ws/ws';

function nacexField(value: string): string {
  return value.replace(/\|/g, ' ').trim();
}

function encodeNacexValue(value: string): string {
  let out = '';
  for (const char of value) {
    const code = char.codePointAt(0)!;
    if (code === 0x20) {
      out += '+';
      continue;
    }
    if (
      (code >= 0x30 && code <= 0x39) ||
      (code >= 0x41 && code <= 0x5a) ||
      (code >= 0x61 && code <= 0x7a) ||
      code === 0x2d ||
      code === 0x5f ||
      code === 0x2e
    ) {
      out += char;
      continue;
    }
    if (code <= 0xff) {
      out += `%${code.toString(16).toUpperCase().padStart(2, '0')}`;
      continue;
    }
    out += '%3F';
  }
  return out;
}

function encodeNacexData(pairs: string[]): string {
  return pairs
    .map((pair) => {
      const eq = pair.indexOf('=');
      if (eq === -1) return pair;
      return `${pair.slice(0, eq)}=${encodeNacexValue(pair.slice(eq + 1))}`;
    })
    .join('|');
}

async function decodeNacexResponse(response: Response): Promise<string> {
  const buffer = await response.arrayBuffer();
  return new TextDecoder('iso-8859-1').decode(buffer);
}

function parsePutExpedicionResponse(raw: string): { tracking: string; albaran?: string } | null {
  const text = raw.trim();
  if (!text || text.toUpperCase().startsWith('ERROR')) return null;
  const parts = text.split('|').map((p) => p.trim());
  if (parts[0] === 'OK' && parts[1]) return { tracking: parts[1], albaran: parts[2] };
  if (/^\d+$/.test(parts[0] ?? '')) return { tracking: parts[0], albaran: parts[1] };
  return null;
}

export type NacexReturnShipmentInput = {
  orderId: string;
  customerName: string;
  customerPhone: string;
  customerEmail?: string;
  /** Dirección del cliente (remitente). */
  originStreet: string;
  originCity: string;
  originZip: string;
  /** Punto Nacex donde deja el paquete (opcional; tip_ser 31). */
  shopCode?: string;
  shopName?: string;
  shopAddress?: string;
  shopCity?: string;
  shopZip?: string;
};

export type NacexReturnShipmentResult =
  | { ok: true; tracking: string; albaran?: string }
  | { ok: false; error: string };

export async function createNacexReturnShipment(
  input: NacexReturnShipmentInput,
): Promise<NacexReturnShipmentResult> {
  const NACEX_USER = process.env.NACEX_USER || '';
  const NACEX_PASS = process.env.NACEX_PASS || '';
  const NACEX_AGENCY = process.env.NACEX_AGENCY || '';
  const NACEX_CLIENTE = (process.env.NACEX_CLIENTE || '').replace(/\D/g, '').slice(0, 5);
  const storeName = process.env.NACEX_NOMBRE_RECOGIDA || 'Modas Me lo Merezco';
  const storeDir = process.env.NACEX_DIR_RECOGIDA || '';
  const storeCp = process.env.NACEX_CP_RECOGIDA || '';
  const storeCity = process.env.NACEX_POBLACION_RECOGIDA || 'Benalmadena';
  const storeTel = (process.env.NACEX_TEL_RECOGIDA || '').replace(/\D/g, '').slice(0, 15) || '600000000';

  if (!NACEX_USER || !NACEX_PASS || !NACEX_AGENCY || !NACEX_CLIENTE) {
    return { ok: false, error: 'Credenciales Nacex no configuradas' };
  }
  if (!storeDir || !storeCp) {
    return {
      ok: false,
      error: 'Falta dirección de tienda (NACEX_DIR_RECOGIDA / NACEX_CP_RECOGIDA)',
    };
  }

  const useShop = Boolean(input.shopCode && /^\d{1,6}$/.test(input.shopCode));
  const phone = input.customerPhone.replace(/\D/g, '').slice(0, 15) || '600000000';

  // Remitente = cliente (o datos del punto); destinatario = tienda.
  const recName = useShop
    ? nacexField(input.shopName || input.customerName)
    : nacexField(input.customerName);
  const recDir = useShop
    ? nacexField(input.shopAddress || input.originStreet)
    : nacexField(input.originStreet || input.originCity);
  const recCp = useShop
    ? nacexField(input.shopZip || input.originZip)
    : nacexField(input.originZip);
  const recCity = useShop
    ? nacexField(input.shopCity || input.originCity)
    : nacexField(input.originCity);

  const pairs = [
    `del_cli=${NACEX_AGENCY}`,
    `num_cli=${NACEX_CLIENTE}`,
    `tip_ser=${useShop ? '31' : '08'}`,
    // Cliente paga el envío de devolución
    `tip_cob=O`,
    `ref_cli=RET-${(input.orderId || 'ORD').split('-')[0]}`,
    `tip_env=2`,
    `bul=001`,
    `kil=00001.000`,
    `nom_rec=${recName}`,
    `dir_rec=${recDir}`,
    `pais_rec=ES`,
    `cp_rec=${recCp}`,
    `pob_rec=${recCity}`,
    `tel_rec=${phone}`,
    `nom_ent=${nacexField(storeName)}`,
    `dir_ent=${nacexField(storeDir)}`,
    `pais_ent=ES`,
    `cp_ent=${nacexField(storeCp)}`,
    `pob_ent=${nacexField(storeCity)}`,
    `tel_ent=${storeTel}`,
  ];

  if (useShop && input.shopCode) {
    pairs.push(`shop_codigo=${input.shopCode}`);
    const email = (input.customerEmail || '').trim();
    if (email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      pairs.push('tip_pre1=E', 'mod_pre1=S', `pre1=${nacexField(email)}`);
    } else {
      pairs.push('tip_pre1=S', 'mod_pre1=S', `pre1=${phone}`);
    }
  }

  try {
    const response = await fetch(
      `${NACEX_WS_URL}?method=putExpedicion&user=${encodeURIComponent(NACEX_USER)}&pass=${encodeURIComponent(NACEX_PASS)}&data=${encodeNacexData(pairs)}`,
    );
    const raw = await decodeNacexResponse(response);
    const created = parsePutExpedicionResponse(raw);
    if (!created) {
      return { ok: false, error: raw.trim() || 'Nacex no pudo crear la expedición de devolución' };
    }
    return { ok: true, tracking: created.tracking, albaran: created.albaran };
  } catch (err) {
    console.error('[nacex-return]', err);
    return { ok: false, error: 'Error al contactar con Nacex' };
  }
}
