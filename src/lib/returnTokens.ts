import crypto from 'crypto';
import { buildReturnCtaHtml } from './returnLinks.js';

const RETURN_TOKEN_TTL_SEC = 30 * 24 * 60 * 60; // 30 días

function getSecret(): string {
  return (
    process.env.ADMIN_ACTION_SECRET?.trim() ||
    process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() ||
    process.env.GMAIL_APP_PASSWORD?.trim() ||
    'melomerezco-return'
  );
}

export type ReturnSignedAction =
  | 'return-access'
  | 'approve-return'
  | 'reject-return';

export function createReturnToken(orderId: string, action: ReturnSignedAction): string {
  const exp = Math.floor(Date.now() / 1000) + RETURN_TOKEN_TTL_SEC;
  const payload = `${action}.${orderId}.${exp}`;
  const sig = crypto.createHmac('sha256', getSecret()).update(payload).digest('base64url');
  return `${exp}.${sig}`;
}

export function verifyReturnToken(
  orderId: string,
  action: ReturnSignedAction,
  token: string,
): boolean {
  const [expRaw, sig] = String(token || '').split('.');
  const exp = Number.parseInt(expRaw || '', 10);
  if (!sig || !Number.isFinite(exp) || exp < Math.floor(Date.now() / 1000)) {
    return false;
  }
  const payload = `${action}.${orderId}.${exp}`;
  const expected = crypto.createHmac('sha256', getSecret()).update(payload).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function buildReturnPageUrl(siteUrl: string, orderId: string): string {
  const token = createReturnToken(orderId, 'return-access');
  const params = new URLSearchParams({ token });
  return `${siteUrl.replace(/\/$/, '')}/devolver/${encodeURIComponent(orderId)}?${params.toString()}`;
}

export function buildReturnShipPageUrl(siteUrl: string, orderId: string): string {
  const token = createReturnToken(orderId, 'return-access');
  const params = new URLSearchParams({ token });
  return `${siteUrl.replace(/\/$/, '')}/devolver/${encodeURIComponent(orderId)}/envio?${params.toString()}`;
}

export function buildApproveReturnUrl(siteUrl: string, orderId: string, returnId: string): string {
  const token = createReturnToken(orderId, 'approve-return');
  const params = new URLSearchParams({
    action: 'approve',
    orderId,
    returnId,
    token,
  });
  return `${siteUrl.replace(/\/$/, '')}/api/returns?${params.toString()}`;
}

export function buildRejectReturnUrl(siteUrl: string, orderId: string, returnId: string): string {
  const token = createReturnToken(orderId, 'reject-return');
  const params = new URLSearchParams({
    action: 'reject',
    orderId,
    returnId,
    token,
  });
  return `${siteUrl.replace(/\/$/, '')}/api/returns?${params.toString()}`;
}

/** Bloque HTML con CTA firmado «Devolver pedido» (solo servidor). */
export function buildReturnCtaBlock(siteUrl: string, orderId: string, emphasize = false): string {
  return buildReturnCtaHtml({
    href: buildReturnPageUrl(siteUrl, orderId),
    emphasize,
  });
}
