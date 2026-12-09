import CryptoJS from 'crypto-js';

const REDSYS_REST_PROD = 'https://sis.redsys.es/sis/rest/trataPeticionREST';
const REDSYS_REST_TEST = 'https://sis-t.redsys.es:25443/sis/rest/trataPeticionREST';

function signRedsysPayload(
  merchantParams: Record<string, string>,
  secretKey: string,
): { merchantParameters: string; signature: string } {
  const merchantParamsString = JSON.stringify(merchantParams);
  const merchantParameters = CryptoJS.enc.Base64.stringify(
    CryptoJS.enc.Utf8.parse(merchantParamsString),
  );

  const key = CryptoJS.enc.Base64.parse(secretKey);
  const iv = CryptoJS.enc.Hex.parse('0000000000000000');
  const orderId = merchantParams.DS_MERCHANT_ORDER;
  const cipher = CryptoJS.TripleDES.encrypt(orderId, key, {
    iv,
    mode: CryptoJS.mode.CBC,
    padding: CryptoJS.pad.ZeroPadding,
  });
  const signature = CryptoJS.enc.Base64.stringify(
    CryptoJS.HmacSHA256(merchantParameters, cipher.ciphertext),
  );

  return { merchantParameters, signature };
}

function decodeResponseParams(raw: unknown): Record<string, unknown> {
  if (!raw || typeof raw !== 'object') return {};
  const obj = raw as Record<string, unknown>;
  const b64 = obj.Ds_MerchantParameters || obj.DS_MERCHANTPARAMETERS;
  if (typeof b64 === 'string' && b64.trim()) {
    try {
      let normalized = b64.trim().replace(/ /g, '+').replace(/-/g, '+').replace(/_/g, '/');
      while (normalized.length % 4 !== 0) normalized += '=';
      return JSON.parse(Buffer.from(normalized, 'base64').toString('utf8')) as Record<
        string,
        unknown
      >;
    } catch {
      return obj;
    }
  }
  return obj;
}

export type RedsysRefundResult =
  | { ok: true; responseCode: string; raw: unknown }
  | { ok: false; error: string; responseCode?: string; raw?: unknown };

/**
 * Devolución total/parcial vía REST Redsys (TRANSACTIONTYPE = 3).
 * Requiere el mismo DS_MERCHANT_ORDER del cobro original.
 */
export async function refundViaRedsys(opts: {
  redsysOrder: string;
  amountEuros: number;
}): Promise<RedsysRefundResult> {
  const merchantCode =
    process.env.REDSYS_COMMERCE_NUMBER || process.env.VITE_REDSYS_COMMERCE_NUMBER;
  const terminal =
    process.env.REDSYS_TERMINAL_NUMBER || process.env.VITE_REDSYS_TERMINAL_NUMBER || '001';
  const secretKey = process.env.REDSYS_SECRET_KEY || process.env.VITE_REDSYS_SECRET_KEY;

  if (!merchantCode || !secretKey) {
    return { ok: false, error: 'Faltan credenciales Redsys en el servidor' };
  }

  const amountCents = Math.round(Number(opts.amountEuros) * 100);
  if (!opts.redsysOrder?.trim() || !Number.isFinite(amountCents) || amountCents <= 0) {
    return { ok: false, error: 'Importe o referencia Redsys no válidos' };
  }

  const merchantParams = {
    DS_MERCHANT_AMOUNT: String(amountCents),
    DS_MERCHANT_ORDER: opts.redsysOrder.trim(),
    DS_MERCHANT_MERCHANTCODE: merchantCode,
    DS_MERCHANT_CURRENCY: '978',
    DS_MERCHANT_TERMINAL: terminal,
    DS_MERCHANT_TRANSACTIONTYPE: '3',
  };

  const { merchantParameters, signature } = signRedsysPayload(merchantParams, secretKey);
  const useProd = process.env.VERCEL_ENV === 'production' || process.env.NODE_ENV === 'production';
  const endpoint = useProd ? REDSYS_REST_PROD : REDSYS_REST_TEST;

  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        Ds_SignatureVersion: 'HMAC_SHA256_V1',
        Ds_MerchantParameters: merchantParameters,
        Ds_Signature: signature,
      }),
    });

    const raw = await response.json().catch(() => null);
    if (!response.ok) {
      return {
        ok: false,
        error: `Redsys HTTP ${response.status}`,
        raw: raw ?? undefined,
      };
    }

    const decoded = decodeResponseParams(raw);
    const responseCode = String(
      decoded.Ds_Response ?? decoded.DS_RESPONSE ?? '',
    ).padStart(4, '0');

    // 0900 = devolución OK
    if (responseCode === '0900') {
      return { ok: true, responseCode, raw };
    }

    const errorCode = String(
      (raw as { errorCode?: string } | null)?.errorCode ||
        decoded.Ds_ErrorCode ||
        decoded.errorCode ||
        responseCode ||
        'desconocido',
    );

    return {
      ok: false,
      error: `Redsys rechazó la devolución (${errorCode})`,
      responseCode,
      raw: raw ?? undefined,
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Error de red con Redsys',
    };
  }
}
