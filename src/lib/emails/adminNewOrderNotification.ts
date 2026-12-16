import crypto from 'crypto';
import nodemailer from 'nodemailer';
import type { Order, OrderItem } from '../../types/index.js';
import { getOrderContact } from '../orderContact.js';
import { formatCarrierLabel, isStorePickup } from '../orderFulfillment.js';
import {
  buildOrderItemsEmailRows,
  buildOrderItemsEmailTableHead,
  buildOrderTotalsEmailHtml,
} from '../orderEmailHtml.js';
import { buildReturnCtaBlock } from '../returnTokens.js';

const LOGO_URL = 'https://www.modasmelomerezco.es/logo.png';
const ADMIN_ACTION_TOKEN_TTL_SEC = 7 * 24 * 60 * 60; // 7 días

function getAdminActionSecret(): string {
  return (
    process.env.ADMIN_ACTION_SECRET?.trim() ||
    process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() ||
    process.env.GMAIL_APP_PASSWORD?.trim() ||
    ''
  );
}

type SignedAction =
  | 'send-payment-reminder'
  | 'request-cancel'
  | 'approve-cancel-refund';

function createSignedActionToken(orderId: string, action: SignedAction): string {
  const secret = getAdminActionSecret();
  const exp = Math.floor(Date.now() / 1000) + ADMIN_ACTION_TOKEN_TTL_SEC;
  const payload = `${action}.${orderId}.${exp}`;
  const sig = crypto
    .createHmac('sha256', secret || 'melomerezco-admin')
    .update(payload)
    .digest('base64url');
  return `${exp}.${sig}`;
}

function verifySignedActionToken(
  orderId: string,
  action: SignedAction,
  token: string,
): boolean {
  const secret = getAdminActionSecret();
  const [expRaw, sig] = String(token || '').split('.');
  const exp = Number.parseInt(expRaw || '', 10);
  if (!sig || !Number.isFinite(exp) || exp < Math.floor(Date.now() / 1000)) {
    return false;
  }
  const payload = `${action}.${orderId}.${exp}`;
  const expected = crypto
    .createHmac('sha256', secret || 'melomerezco-admin')
    .update(payload)
    .digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

/** @deprecated Prefer verifySignedActionToken('send-payment-reminder') */
export function createPaymentReminderToken(orderId: string): string {
  return createSignedActionToken(orderId, 'send-payment-reminder');
}

export function verifyPaymentReminderToken(orderId: string, token: string): boolean {
  return verifySignedActionToken(orderId, 'send-payment-reminder', token);
}

export function verifyRequestCancelToken(orderId: string, token: string): boolean {
  return verifySignedActionToken(orderId, 'request-cancel', token);
}

export function verifyApproveCancelRefundToken(orderId: string, token: string): boolean {
  return verifySignedActionToken(orderId, 'approve-cancel-refund', token);
}

export function buildSendPaymentReminderUrl(adminBaseUrl: string, orderId: string): string {
  const token = createSignedActionToken(orderId, 'send-payment-reminder');
  const params = new URLSearchParams({
    action: 'send-payment-reminder',
    orderId,
    token,
  });
  return `${adminBaseUrl.replace(/\/$/, '')}/api/notify-admin-order?${params.toString()}`;
}

export function buildRequestCancelUrl(adminBaseUrl: string, orderId: string): string {
  const token = createSignedActionToken(orderId, 'request-cancel');
  const params = new URLSearchParams({
    action: 'request-cancel',
    orderId,
    token,
  });
  return `${adminBaseUrl.replace(/\/$/, '')}/api/notify-admin-order?${params.toString()}`;
}

export function buildApproveCancelRefundUrl(adminBaseUrl: string, orderId: string): string {
  const token = createSignedActionToken(orderId, 'approve-cancel-refund');
  const params = new URLSearchParams({
    action: 'approve-cancel-refund',
    orderId,
    token,
  });
  return `${adminBaseUrl.replace(/\/$/, '')}/api/notify-admin-order?${params.toString()}`;
}

const DEFAULT_ADMIN_ORDER_EMAILS = [
  'modasmelomerezcoshop@gmail.com',
  'albertosanzdev@gmail.com',
] as const;

/**
 * Destinatarios de avisos de pedido al admin.
 * Siempre incluye tienda + Alberto; ADMIN_ORDER_EMAIL puede añadir más (coma/punto-y-coma).
 */
export function getAdminOrderNotifyEmails(): string[] {
  const configured = process.env.ADMIN_ORDER_EMAIL?.trim();
  const fromEnv = configured
    ? configured
        .split(/[,;]/)
        .map((email) => email.trim().toLowerCase())
        .filter((email) => email.includes('@'))
    : [];
  return [
    ...new Set([
      ...DEFAULT_ADMIN_ORDER_EMAILS.map((email) => email.toLowerCase()),
      ...fromEnv,
    ]),
  ];
}

export function getAdminOrderNotifyEmail(): string {
  return getAdminOrderNotifyEmails().join(', ');
}

function createGmailTransporter() {
  const gmailUser = process.env.GMAIL_USER;
  const gmailPass = process.env.GMAIL_APP_PASSWORD;
  if (!gmailUser || !gmailPass) return null;

  return nodemailer.createTransport({
    host: 'smtp.gmail.com',
    port: 465,
    secure: true,
    auth: { user: gmailUser, pass: gmailPass },
  });
}

export function getSiteUrl(): string {
  const url =
    process.env.SITE_URL ||
    process.env.VITE_SITE_URL ||
    'https://www.modasmelomerezco.es';
  return url.replace(/\/$/, '');
}

function buildAdminOrderUrl(adminBaseUrl: string, orderId: string): string {
  return `${adminBaseUrl}/admin?tab=orders&order=${encodeURIComponent(orderId)}`;
}

export function describeRedsysFailureCode(responseCode?: number): string {
  if (responseCode === undefined || !Number.isFinite(responseCode)) {
    return 'El cliente salió de la pasarela o no completó el pago.';
  }
  const padded = String(Math.trunc(responseCode)).padStart(4, '0');
  const map: Record<string, string> = {
    '0101': 'Tarjeta caducada (cód. 0101)',
    '0102': 'Tarjeta bloqueada temporalmente o bajo sospecha de fraude (cód. 0102)',
    '0106': 'Intentos de PIN excedidos (cód. 0106)',
    '0116': 'Saldo insuficiente en la tarjeta (cód. 0116)',
    '0118': 'Tarjeta no registrada (cód. 0118)',
    '0129': 'Código de seguridad (CVV2/CVC2) incorrecto (cód. 0129)',
    '0180': 'Tarjeta ajena al servicio (cód. 0180)',
    '0184': 'Error en la autenticación del titular (cód. 0184)',
    '0190': 'Denegación del banco emisor sin especificar motivo (cód. 0190)',
    '0191': 'Fecha de caducidad errónea (cód. 0191)',
    '9051': 'Número de pedido repetido (cód. 9051)',
    '9104': 'Comercio con titular seguro y titular sin clave (cód. 9104)',
    '9915': 'Cancelado por el cliente en la pasarela de pago (cód. 9915)',
  };
  return map[padded] || `Pago rechazado o no completado en Redsys (cód. ${padded})`;
}

export function buildAdminNewOrderEmailHtml(
  order: Order,
  items: OrderItem[],
  adminBaseUrl: string,
): string {
  const orderId = order.order_id.split('-')[0].toUpperCase();
  const contact = getOrderContact(order);
  const itemsHtml = items.length > 0 ? buildOrderItemsEmailRows(items) : '';
  const tableHead = buildOrderItemsEmailTableHead(items);
  const totalsHtml = buildOrderTotalsEmailHtml({ ...order, items });
  const adminUrl = buildAdminOrderUrl(adminBaseUrl, order.order_id);
  const paymentLabel = order.payment_method || order.payment_status || '—';
  const storePickup = isStorePickup(order);
  const carrierLabel = formatCarrierLabel(order.carrier);

  const addressLines = [
    order.shipping_street,
    [order.shipping_floor, order.shipping_door].filter(Boolean).join(' ') &&
      `Piso ${order.shipping_floor || ''} ${order.shipping_door || ''}`.trim(),
    [order.shipping_zip, order.shipping_city, order.shipping_province].filter(Boolean).join(' '),
  ]
    .filter(Boolean)
    .map((line) => `<p style="margin: 4px 0;">${line}</p>`)
    .join('');

  return `
    <div style="font-family: sans-serif; max-width: 600px; margin: 0 auto; border: 1px solid #eee; padding: 40px; border-radius: 10px;">
      <div style="text-align: center; margin-bottom: 20px;">
        <img src="${LOGO_URL}" alt="Modas Me lo Merezco" style="width: 180px; height: auto;">
      </div>
      <h1 style="color: #000; text-transform: uppercase; font-style: italic; border-bottom: 2px solid #ff3366; padding-bottom: 16px; text-align: center; font-size: 22px;">
        Nuevo pedido <span style="color: #ff3366;">#${orderId}</span>
      </h1>
      <p style="text-align: center; font-size: 15px; color: #333;">
        Hay un pedido pagado listo para preparar.
        ${storePickup
          ? ' El cliente lo recogerá en tienda (C/ Sol, 5, Benalmádena). Márcalo como recogido en el panel cuando se lo lleve.'
          : ' <strong>Genera la etiqueta Nacex</strong> desde el panel de administración.'}
      </p>

      <div style="text-align: center; margin: 28px 0;">
        <a href="${adminUrl}" style="background: #ff3366; color: #fff; padding: 16px 28px; text-decoration: none; border-radius: 8px; font-weight: bold; display: inline-block; text-transform: uppercase; letter-spacing: 1px; font-size: 12px;">
          Ver pedido en admin →
        </a>
      </div>

      <div style="background: #fff5f7; border: 1px solid #ffd6e0; padding: 20px; border-radius: 8px; margin: 24px 0; font-size: 14px;">
        <h3 style="margin: 0 0 12px 0; text-transform: uppercase; font-size: 11px; color: #ff3366; letter-spacing: 0.1em;">Cliente</h3>
        <p style="margin: 4px 0;"><strong>Nombre:</strong> ${contact.name || '—'}</p>
        <p style="margin: 4px 0;"><strong>Email:</strong> ${contact.email || '—'}</p>
        <p style="margin: 4px 0;"><strong>Teléfono:</strong> ${contact.phone || '—'}</p>
        <p style="margin: 4px 0;"><strong>Pago:</strong> ${paymentLabel}</p>
        <p style="margin: 4px 0;"><strong>Envío:</strong> ${carrierLabel}</p>
      </div>

      <div style="background: #f9f9f9; padding: 20px; border-radius: 8px; margin: 20px 0; font-size: 13px;">
        <h4 style="margin: 0 0 10px 0; text-transform: uppercase; font-size: 11px; color: #888;">
          ${storePickup || (order.carrier || '').toLowerCase().includes('nacex')
            ? 'Dirección de facturación'
            : 'Dirección de envío'}
        </h4>
        ${
          storePickup
            ? `<p style="margin: 4px 0;"><strong>Recogida:</strong> C/ Sol, 5 · Benalmádena</p>${addressLines ? `<div style="margin-top: 10px;">${addressLines}</div>` : ''}`
            : addressLines || '<p>Sin dirección detallada</p>'
        }
      </div>

      ${
        items.length > 0
          ? `
      <div style="margin: 24px 0;">
        <h3 style="border-bottom: 1px solid #eee; padding-bottom: 8px; text-transform: uppercase; font-size: 11px; color: #888;">Artículos</h3>
        <table style="width: 100%; border-collapse: collapse;">
          <thead>${tableHead}</thead>
          <tbody>${itemsHtml}</tbody>
        </table>
        <div style="margin-top: 16px; text-align: right; font-weight: bold;">${totalsHtml}</div>
      </div>`
          : ''
      }

      <p style="font-size: 12px; color: #666; text-align: center; margin-top: 24px;">
        ID completo del pedido: <code style="background: #f0f0f0; padding: 2px 6px;">${order.order_id}</code>
      </p>
      <hr style="border: 0; border-top: 1px solid #eee; margin: 24px 0;" />
      <p style="font-size: 11px; color: #999; text-align: center;">
        Panel admin: <a href="${adminUrl}">${adminUrl}</a>
      </p>
    </div>
  `;
}

export function buildAdminPaymentFailedEmailHtml(
  order: Order,
  items: OrderItem[],
  adminBaseUrl: string,
  responseCode?: number,
): string {
  const orderId = order.order_id.split('-')[0].toUpperCase();
  const contact = getOrderContact(order);
  const itemsHtml = items.length > 0 ? buildOrderItemsEmailRows(items) : '';
  const tableHead = buildOrderItemsEmailTableHead(items);
  const totalsHtml = buildOrderTotalsEmailHtml({ ...order, items });
  const adminOrderUrl = buildAdminOrderUrl(adminBaseUrl, order.order_id);
  const paymentLink = `${adminBaseUrl}/pagar/${order.order_id}`;
  const sendReminderUrl = buildSendPaymentReminderUrl(adminBaseUrl, order.order_id);
  const reason = describeRedsysFailureCode(responseCode);
  const paymentLabel = order.payment_method || 'Redsys';
  const customerEmail = contact.email || '—';

  return `
    <div style="font-family: sans-serif; max-width: 600px; margin: 0 auto; border: 1px solid #fde68a; padding: 40px; border-radius: 10px; background: #ffffff;">
      <div style="text-align: center; margin-bottom: 20px;">
        <img src="${LOGO_URL}" alt="Modas Me lo Merezco" style="width: 180px; height: auto;">
      </div>

      <div style="background: #fffbeb; border: 1px solid #f59e0b; color: #92400e; padding: 12px 16px; border-radius: 8px; text-align: center; font-size: 12px; font-weight: bold; text-transform: uppercase; letter-spacing: 0.08em; margin-bottom: 20px;">
        Pago NO completado — No enviar todavía
      </div>

      <h1 style="color: #000; text-transform: uppercase; font-style: italic; border-bottom: 2px solid #d97706; padding-bottom: 16px; text-align: center; font-size: 22px;">
        Intento sin pago <span style="color: #d97706;">#${orderId}</span>
      </h1>

      <p style="text-align: center; font-size: 14px; color: #333; line-height: 1.5;">
        Un cliente ha intentado comprar pero <strong>el pago no se ha completado</strong>.<br />
        <strong>Motivo:</strong> ${reason}
      </p>

      <div style="text-align: center; margin: 28px 0;">
        <a href="${sendReminderUrl}" style="background: #111; color: #fff; padding: 16px 28px; text-decoration: none; border-radius: 8px; font-weight: bold; display: inline-block; text-transform: uppercase; letter-spacing: 1px; font-size: 12px;">
          Enviar aviso de pago al cliente
        </a>
        <p style="margin: 10px 0 0 0; font-size: 12px; color: #666;">
          Se enviará un correo a <strong>${customerEmail}</strong> con el enlace para pagar.
        </p>
      </div>

      <div style="text-align: center; margin: 8px 0 28px 0;">
        <a href="${adminOrderUrl}" style="background: #d97706; color: #fff; padding: 12px 22px; text-decoration: none; border-radius: 8px; font-weight: bold; display: inline-block; text-transform: uppercase; letter-spacing: 1px; font-size: 11px;">
          Ver pedido en admin
        </a>
      </div>

      <div style="background: #fffbeb; border: 1px solid #fde68a; padding: 20px; border-radius: 8px; margin: 24px 0; font-size: 14px;">
        <h3 style="margin: 0 0 12px 0; text-transform: uppercase; font-size: 11px; color: #b45309; letter-spacing: 0.1em;">Cliente</h3>
        <p style="margin: 4px 0;"><strong>Nombre:</strong> ${contact.name || '—'}</p>
        <p style="margin: 4px 0;"><strong>Email:</strong> ${contact.email || '—'}</p>
        <p style="margin: 4px 0;"><strong>Teléfono:</strong> ${contact.phone || '—'}</p>
        <p style="margin: 4px 0;"><strong>Método:</strong> ${paymentLabel}</p>
      </div>

      ${
        items.length > 0
          ? `
      <div style="margin: 24px 0;">
        <h3 style="border-bottom: 1px solid #eee; padding-bottom: 8px; text-transform: uppercase; font-size: 11px; color: #888;">Artículos del intento</h3>
        <table style="width: 100%; border-collapse: collapse;">
          <thead>${tableHead}</thead>
          <tbody>${itemsHtml}</tbody>
        </table>
        <div style="margin-top: 16px; text-align: right; font-weight: bold;">${totalsHtml}</div>
      </div>`
          : ''
      }

      <div style="background: #f9f9f9; padding: 14px 18px; border-radius: 8px; margin-top: 20px; font-size: 12px; color: #555;">
        <p style="margin: 0 0 6px 0; font-weight: bold; text-transform: uppercase; font-size: 10px; color: #888;">Enlace de pago directo (por si quieres copiarlo):</p>
        <p style="margin: 0; word-break: break-all;"><a href="${paymentLink}" style="color: #b45309;">${paymentLink}</a></p>
      </div>

      <p style="font-size: 12px; color: #666; text-align: center; margin-top: 24px;">
        ID completo del pedido: <code style="background: #f0f0f0; padding: 2px 6px;">${order.order_id}</code>
      </p>
      <hr style="border: 0; border-top: 1px solid #eee; margin: 24px 0;" />
      <p style="font-size: 11px; color: #999; text-align: center;">
        Abrir pedido en admin: <a href="${adminOrderUrl}">${adminOrderUrl}</a>
      </p>
    </div>
  `;
}

function resolveOrderItems(order: Order, items: OrderItem[]): OrderItem[] {
  return items.length > 0 ? items : order.items || [];
}

/** Confirmación al cliente tras pago OK (webhook Redsys). */
export async function sendCustomerOrderConfirmationEmail(
  order: Order,
  items: OrderItem[] = [],
): Promise<void> {
  const customerEmail = order.customer_email?.trim();
  if (!customerEmail) {
    console.warn('[customer-order-email] Pedido sin customer_email; no se envía confirmación.');
    return;
  }

  const transporter = createGmailTransporter();
  if (!transporter) {
    console.warn('[customer-order-email] Gmail no configurado.');
    return;
  }

  const orderItems = resolveOrderItems(order, items);
  const orderId = order.order_id.split('-')[0].toUpperCase();
  const itemsHtml = orderItems.length > 0 ? buildOrderItemsEmailRows(orderItems) : '';
  const tableHead = buildOrderItemsEmailTableHead(orderItems);
  const totalsHtml = buildOrderTotalsEmailHtml({ ...order, items: orderItems });
  const siteUrl = getSiteUrl();
  const requestCancelUrl = buildRequestCancelUrl(siteUrl, order.order_id);

  const html = `
    <div style="font-family: sans-serif; max-width: 600px; margin: 0 auto; border: 1px solid #eee; padding: 40px; border-radius: 10px;">
      <div style="text-align: center; margin-bottom: 10px;">
        <img src="${LOGO_URL}" alt="Modas Me lo Merezco" style="width: 200px; height: auto;">
      </div>
      <h1 style="color: #000; text-transform: uppercase; font-style: italic; border-bottom: 2px solid #000; padding-bottom: 20px; text-align: center;">
        Pedido <span style="color: #ff3366;">#${orderId}</span> Confirmado
      </h1>
      <p style="text-align: center;">¡Hola!</p>
      <p style="text-align: center;">Gracias por tu compra en <strong>Modas Me lo Merezco</strong>. Tu pedido ya ha sido pagado y está siendo preparado.</p>
      <div style="margin: 30px 0;">
        <h3 style="border-bottom: 1px solid #eee; padding-bottom: 10px; text-transform: uppercase; font-size: 12px; color: #888;">Detalles de tu compra</h3>
        <table style="width: 100%; border-collapse: collapse;">
          <thead>${tableHead}</thead>
          <tbody>${itemsHtml}</tbody>
        </table>
        <div style="margin-top: 20px; text-align: right; font-weight: bold;">${totalsHtml}</div>
      </div>
      <div style="background: #f9f9f9; padding: 20px; border-radius: 5px; margin: 20px 0; font-size: 13px;">
        <h4 style="margin-top: 0; text-transform: uppercase; font-size: 11px; color: #888;">Dirección de Envío</h4>
        <p style="margin: 5px 0;">${order.shipping_street || ''}</p>
        <p style="margin: 5px 0;">${order.shipping_zip || ''} ${order.shipping_city || ''}, ${order.shipping_province || ''}</p>
      </div>
      <div style="background: #fff7f9; border: 1px solid #fecdd3; padding: 20px; border-radius: 8px; margin: 24px 0; text-align: center;">
        <p style="margin: 0 0 14px 0; font-size: 13px; color: #555; line-height: 1.5;">
          ¿Te has equivocado de talla o quieres cancelar <strong>antes del envío</strong>?
        </p>
        <a href="${requestCancelUrl}" style="background: #111; color: #fff; padding: 14px 24px; text-decoration: none; border-radius: 6px; font-weight: bold; display: inline-block; text-transform: uppercase; letter-spacing: 1px; font-size: 11px;">
          Solicitar cancelación y devolución
        </a>
        <p style="margin: 12px 0 0 0; font-size: 11px; color: #888;">
          Solo disponible mientras el pedido no se haya enviado.
        </p>
      </div>
      ${buildReturnCtaBlock(siteUrl, order.order_id, false)}
      <hr style="border: 0; border-top: 1px solid #eee; margin: 30px 0;" />
      <p style="font-size: 11px; color: #999; text-align: center;">Si tienes alguna pregunta, simplemente responde a este email. Gracias por confiar en nosotros.</p>
    </div>
  `;

  const gmailUser = process.env.GMAIL_USER!;
  await transporter.sendMail({
    from: `"Modas Me lo Merezco" <${gmailUser}>`,
    to: customerEmail,
    subject: `Confirmación de pedido #${orderId} - Modas Me lo Merezco`,
    html,
  });
}

/** Aviso a la tienda tras un pedido confirmado (pago OK). */
export async function sendAdminNewOrderEmail(
  order: Order,
  items: OrderItem[] = [],
): Promise<void> {
  const transporter = createGmailTransporter();
  if (!transporter) {
    console.warn('[admin-order-email] Gmail no configurado; no se envía aviso al admin.');
    return;
  }

  const to = getAdminOrderNotifyEmail();
  const adminBaseUrl = getSiteUrl();
  const adminOrderUrl = buildAdminOrderUrl(adminBaseUrl, order.order_id);
  const orderItems = resolveOrderItems(order, items);
  const orderId = order.order_id.split('-')[0].toUpperCase();
  const contact = getOrderContact(order);
  const html = buildAdminNewOrderEmailHtml(order, orderItems, adminBaseUrl);
  const gmailUser = process.env.GMAIL_USER!;

  await transporter.sendMail({
    from: `"Modas Me lo Merezco" <${gmailUser}>`,
    to,
    subject: `Nuevo pedido #${orderId} — generar etiqueta Nacex`,
    html,
    text: [
      `Nuevo pedido pagado #${orderId}.`,
      `Cliente: ${contact.name || '—'} | ${contact.email || '—'} | ${contact.phone || '—'}`,
      `Total: ${Number(order.total_amount || 0).toFixed(2)}€`,
      `Ver pedido en admin: ${adminOrderUrl}`,
    ].join('\n'),
  });
}

/** Aviso distinto al admin cuando un pago falla o es cancelado en Redsys. */
export async function sendAdminPaymentFailedEmail(
  order: Order,
  items: OrderItem[] = [],
  responseCode?: number,
): Promise<boolean> {
  const transporter = createGmailTransporter();
  if (!transporter) {
    console.warn('[admin-payment-failed-email] Gmail no configurado; no se envía aviso al admin.');
    return false;
  }

  const to = getAdminOrderNotifyEmail();
  const adminBaseUrl = getSiteUrl();
  const adminOrderUrl = buildAdminOrderUrl(adminBaseUrl, order.order_id);
  const paymentLink = `${adminBaseUrl}/pagar/${order.order_id}`;
  const sendReminderUrl = buildSendPaymentReminderUrl(adminBaseUrl, order.order_id);
  const orderItems = resolveOrderItems(order, items);
  const orderId = order.order_id.split('-')[0].toUpperCase();
  const contact = getOrderContact(order);
  const reason = describeRedsysFailureCode(responseCode);
  const html = buildAdminPaymentFailedEmailHtml(order, orderItems, adminBaseUrl, responseCode);
  const gmailUser = process.env.GMAIL_USER!;

  try {
    await transporter.sendMail({
      from: `"Modas Me lo Merezco" <${gmailUser}>`,
      to,
      subject: `⚠️ Pago no completado en pedido #${orderId} — revisar en admin`,
      html,
      text: [
        `PAGO NO COMPLETADO — Pedido #${orderId} (NO ENVIAR TODAVÍA).`,
        `Motivo: ${reason}`,
        `Cliente: ${contact.name || '—'} | ${contact.email || '—'} | ${contact.phone || '—'}`,
        `Total: ${Number(order.total_amount || 0).toFixed(2)}€`,
        `Enviar aviso de pago al cliente: ${sendReminderUrl}`,
        `Ver pedido en admin: ${adminOrderUrl}`,
        `Enlace directo de pago: ${paymentLink}`,
      ].join('\n'),
    });
    return true;
  } catch (err) {
    console.error('[admin-payment-failed-email] Error enviando aviso de pago fallido:', err);
    return false;
  }
}

function shortOrderId(orderId: string): string {
  return orderId.split('-')[0].toUpperCase();
}

function orderTimestamp(order: Order): string {
  const raw = (order as Order & { order_date?: string }).order_date || order.created_at;
  if (!raw) return '—';
  try {
    return new Date(raw).toLocaleString('es-ES', { timeZone: 'Europe/Madrid' });
  } catch {
    return raw;
  }
}

/** HTML de aviso por uno o varios intentos de pago no completados / abandonados. */
export function buildAdminUnpaidOrdersEmailHtml(
  orders: Order[],
  adminBaseUrl: string,
): string {
  const primary = orders[0];
  const contact = getOrderContact(primary);
  const primaryId = shortOrderId(primary.order_id);
  const adminOrderUrl = buildAdminOrderUrl(adminBaseUrl, primary.order_id);
  const paymentLink = `${adminBaseUrl}/pagar/${primary.order_id}`;
  const sendReminderUrl = buildSendPaymentReminderUrl(adminBaseUrl, primary.order_id);
  const isRetry = orders.length > 1;
  const reason = isRetry
    ? `El cliente ha iniciado ${orders.length} intentos de pago sin completarlos.`
    : 'El cliente salió de la pasarela o no completó el pago.';
  const customerEmail = contact.email || '—';

  const rowsHtml = orders
    .map((order) => {
      const id = shortOrderId(order.order_id);
      const method = order.payment_method || 'Redsys';
      const total = Number(order.total_amount || 0).toFixed(2);
      const when = orderTimestamp(order);
      const payUrl = `${adminBaseUrl}/pagar/${order.order_id}`;
      const adminUrl = buildAdminOrderUrl(adminBaseUrl, order.order_id);
      return `
        <tr>
          <td style="padding: 10px 8px; border-bottom: 1px solid #fde68a; font-size: 13px;">
            <a href="${adminUrl}" style="color: #b45309; font-weight: bold; text-decoration: none;">#${id}</a>
            <div style="font-size: 11px; color: #888; margin-top: 2px;">${when}</div>
          </td>
          <td style="padding: 10px 8px; border-bottom: 1px solid #fde68a; font-size: 13px;">${method}</td>
          <td style="padding: 10px 8px; border-bottom: 1px solid #fde68a; font-size: 13px; text-align: right; font-weight: bold;">${total}€</td>
          <td style="padding: 10px 8px; border-bottom: 1px solid #fde68a; font-size: 12px; text-align: right;">
            <a href="${payUrl}" style="color: #b45309;">Enlace pago</a>
          </td>
        </tr>`;
    })
    .join('');

  const primaryItems = resolveOrderItems(primary, []);
  const itemsHtml = primaryItems.length > 0 ? buildOrderItemsEmailRows(primaryItems) : '';
  const tableHead = buildOrderItemsEmailTableHead(primaryItems);
  const totalsHtml = buildOrderTotalsEmailHtml({ ...primary, items: primaryItems });

  return `
    <div style="font-family: sans-serif; max-width: 600px; margin: 0 auto; border: 1px solid #fde68a; padding: 40px; border-radius: 10px; background: #ffffff;">
      <div style="text-align: center; margin-bottom: 20px;">
        <img src="${LOGO_URL}" alt="Modas Me lo Merezco" style="width: 180px; height: auto;">
      </div>

      <div style="background: #fffbeb; border: 1px solid #f59e0b; color: #92400e; padding: 12px 16px; border-radius: 8px; text-align: center; font-size: 12px; font-weight: bold; text-transform: uppercase; letter-spacing: 0.08em; margin-bottom: 20px;">
        Pago NO completado — No enviar todavía
      </div>

      <h1 style="color: #000; text-transform: uppercase; font-style: italic; border-bottom: 2px solid #d97706; padding-bottom: 16px; text-align: center; font-size: 22px;">
        ${isRetry ? 'Varios intentos sin pago' : 'Intento sin pago'}
        <span style="color: #d97706;">#${primaryId}</span>
      </h1>

      <p style="text-align: center; font-size: 14px; color: #333; line-height: 1.5;">
        Un cliente ha intentado comprar pero <strong>el pago no se ha completado</strong>.<br />
        <strong>Motivo:</strong> ${reason}
      </p>

      <div style="text-align: center; margin: 28px 0;">
        <a href="${sendReminderUrl}" style="background: #111; color: #fff; padding: 16px 28px; text-decoration: none; border-radius: 8px; font-weight: bold; display: inline-block; text-transform: uppercase; letter-spacing: 1px; font-size: 12px;">
          Enviar aviso de pago al cliente
        </a>
        <p style="margin: 10px 0 0 0; font-size: 12px; color: #666;">
          Se enviará un correo a <strong>${customerEmail}</strong> con el enlace para pagar.
        </p>
      </div>

      <div style="text-align: center; margin: 8px 0 28px 0;">
        <a href="${adminOrderUrl}" style="background: #d97706; color: #fff; padding: 12px 22px; text-decoration: none; border-radius: 8px; font-weight: bold; display: inline-block; text-transform: uppercase; letter-spacing: 1px; font-size: 11px;">
          Ver pedido en admin
        </a>
      </div>

      <div style="background: #fffbeb; border: 1px solid #fde68a; padding: 20px; border-radius: 8px; margin: 24px 0; font-size: 14px;">
        <h3 style="margin: 0 0 12px 0; text-transform: uppercase; font-size: 11px; color: #b45309; letter-spacing: 0.1em;">Cliente</h3>
        <p style="margin: 4px 0;"><strong>Nombre:</strong> ${contact.name || '—'}</p>
        <p style="margin: 4px 0;"><strong>Email:</strong> ${contact.email || '—'}</p>
        <p style="margin: 4px 0;"><strong>Teléfono:</strong> ${contact.phone || '—'}</p>
      </div>

      <div style="margin: 24px 0;">
        <h3 style="border-bottom: 1px solid #eee; padding-bottom: 8px; text-transform: uppercase; font-size: 11px; color: #888;">
          ${isRetry ? `Intentos (${orders.length})` : 'Pedido'}
        </h3>
        <table style="width: 100%; border-collapse: collapse;">
          <thead>
            <tr>
              <th style="text-align: left; padding: 8px; font-size: 10px; text-transform: uppercase; color: #888;">Pedido</th>
              <th style="text-align: left; padding: 8px; font-size: 10px; text-transform: uppercase; color: #888;">Método</th>
              <th style="text-align: right; padding: 8px; font-size: 10px; text-transform: uppercase; color: #888;">Total</th>
              <th style="text-align: right; padding: 8px; font-size: 10px; text-transform: uppercase; color: #888;">Pago</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>
      </div>

      ${
        primaryItems.length > 0
          ? `
      <div style="margin: 24px 0;">
        <h3 style="border-bottom: 1px solid #eee; padding-bottom: 8px; text-transform: uppercase; font-size: 11px; color: #888;">Artículos (último intento)</h3>
        <table style="width: 100%; border-collapse: collapse;">
          <thead>${tableHead}</thead>
          <tbody>${itemsHtml}</tbody>
        </table>
        <div style="margin-top: 16px; text-align: right; font-weight: bold;">${totalsHtml}</div>
      </div>`
          : ''
      }

      <div style="background: #f9f9f9; padding: 14px 18px; border-radius: 8px; margin-top: 20px; font-size: 12px; color: #555;">
        <p style="margin: 0 0 6px 0; font-weight: bold; text-transform: uppercase; font-size: 10px; color: #888;">Enlace de pago del intento más reciente:</p>
        <p style="margin: 0; word-break: break-all;"><a href="${paymentLink}" style="color: #b45309;">${paymentLink}</a></p>
      </div>

      <hr style="border: 0; border-top: 1px solid #eee; margin: 24px 0;" />
      <p style="font-size: 11px; color: #999; text-align: center;">
        Abrir en admin: <a href="${adminOrderUrl}">${adminOrderUrl}</a>
      </p>
    </div>
  `;
}

/**
 * Aviso al admin por pedidos pendientes de pago (abandono o reintentos).
 * `orders` debe ir del más reciente al más antiguo.
 */
export async function sendAdminUnpaidOrdersEmail(orders: Order[]): Promise<boolean> {
  if (!orders.length) return false;

  const transporter = createGmailTransporter();
  if (!transporter) {
    console.warn('[admin-unpaid-email] Gmail no configurado; no se envía aviso al admin.');
    return false;
  }

  const to = getAdminOrderNotifyEmail();
  const adminBaseUrl = getSiteUrl();
  const primary = orders[0];
  const primaryId = shortOrderId(primary.order_id);
  const contact = getOrderContact(primary);
  const adminOrderUrl = buildAdminOrderUrl(adminBaseUrl, primary.order_id);
  const paymentLink = `${adminBaseUrl}/pagar/${primary.order_id}`;
  const sendReminderUrl = buildSendPaymentReminderUrl(adminBaseUrl, primary.order_id);
  const html = buildAdminUnpaidOrdersEmailHtml(orders, adminBaseUrl);
  const gmailUser = process.env.GMAIL_USER!;
  const isRetry = orders.length > 1;
  const subject = isRetry
    ? `⚠️ ${orders.length} intentos sin pago (#${primaryId}) — revisar en admin`
    : `⚠️ Pago no completado en pedido #${primaryId} — revisar en admin`;

  try {
    await transporter.sendMail({
      from: `"Modas Me lo Merezco" <${gmailUser}>`,
      to,
      subject,
      html,
      text: [
        `PAGO NO COMPLETADO — Pedido #${primaryId} (NO ENVIAR TODAVÍA).`,
        isRetry
          ? `El cliente ha iniciado ${orders.length} intentos sin completar el pago.`
          : 'El cliente salió de la pasarela o no completó el pago.',
        `Cliente: ${contact.name || '—'} | ${contact.email || '—'} | ${contact.phone || '—'}`,
        `Pedidos: ${orders.map((o) => `#${shortOrderId(o.order_id)}`).join(', ')}`,
        `Total (último): ${Number(primary.total_amount || 0).toFixed(2)}€`,
        `Enviar aviso de pago al cliente: ${sendReminderUrl}`,
        `Abrir pedido en admin: ${adminOrderUrl}`,
        `Enlace directo de pago: ${paymentLink}`,
      ].join('\n'),
    });
    return true;
  } catch (err) {
    console.error('[admin-unpaid-email] Error enviando aviso de pago pendiente:', err);
    return false;
  }
}

/** Aviso al admin: el cliente pide cancelar antes del envío. */
export async function sendAdminCancelRequestEmail(order: Order): Promise<boolean> {
  const transporter = createGmailTransporter();
  if (!transporter) {
    console.warn('[admin-cancel-request] Gmail no configurado.');
    return false;
  }

  const to = getAdminOrderNotifyEmail();
  const adminBaseUrl = getSiteUrl();
  const orderId = shortOrderId(order.order_id);
  const contact = getOrderContact(order);
  const adminOrderUrl = buildAdminOrderUrl(adminBaseUrl, order.order_id);
  const approveUrl = buildApproveCancelRefundUrl(adminBaseUrl, order.order_id);
  const total = Number(order.total_amount || 0).toFixed(2);
  const gmailUser = process.env.GMAIL_USER!;
  const hasRedsys = Boolean(order.redsys_order?.trim());

  const html = `
    <div style="font-family: sans-serif; max-width: 600px; margin: 0 auto; border: 1px solid #fecdd3; padding: 40px; border-radius: 10px; background: #ffffff;">
      <div style="text-align: center; margin-bottom: 20px;">
        <img src="${LOGO_URL}" alt="Modas Me lo Merezco" style="width: 180px; height: auto;">
      </div>
      <div style="background: #fff1f2; border: 1px solid #fb7185; color: #9f1239; padding: 12px 16px; border-radius: 8px; text-align: center; font-size: 12px; font-weight: bold; text-transform: uppercase; letter-spacing: 0.08em; margin-bottom: 20px;">
        Solicitud de cancelación (antes del envío)
      </div>
      <h1 style="color: #000; text-transform: uppercase; font-style: italic; text-align: center; font-size: 22px;">
        Pedido <span style="color: #e11d48;">#${orderId}</span>
      </h1>
      <p style="text-align: center; font-size: 14px; color: #333; line-height: 1.5;">
        El cliente ha pedido <strong>cancelar y devolver</strong> este pedido antes de enviarlo.
      </p>
      <div style="background: #fff1f2; border: 1px solid #fecdd3; padding: 20px; border-radius: 8px; margin: 24px 0; font-size: 14px;">
        <p style="margin: 4px 0;"><strong>Cliente:</strong> ${contact.name || '—'}</p>
        <p style="margin: 4px 0;"><strong>Email:</strong> ${contact.email || '—'}</p>
        <p style="margin: 4px 0;"><strong>Teléfono:</strong> ${contact.phone || '—'}</p>
        <p style="margin: 4px 0;"><strong>Total:</strong> ${total}€</p>
      </div>
      ${
        hasRedsys
          ? `
      <div style="text-align: center; margin: 28px 0;">
        <a href="${approveUrl}" style="background: #e11d48; color: #fff; padding: 16px 28px; text-decoration: none; border-radius: 8px; font-weight: bold; display: inline-block; text-transform: uppercase; letter-spacing: 1px; font-size: 12px;">
          Aprobar y devolver dinero (Redsys)
        </a>
        <p style="margin: 10px 0 0 0; font-size: 12px; color: #666;">
          Ejecuta el reembolso total en la pasarela y marca el pedido como cancelado.
        </p>
      </div>`
          : `
      <p style="text-align: center; font-size: 13px; color: #9f1239; font-weight: bold;">
        Este pedido no tiene referencia Redsys guardada. Haz la devolución en Canales y cancélalo en el admin.
      </p>`
      }
      <div style="text-align: center; margin-top: 16px;">
        <a href="${adminOrderUrl}" style="color: #e11d48; font-size: 12px;">Ver pedido en admin</a>
      </div>
    </div>
  `;

  try {
    await transporter.sendMail({
      from: `"Modas Me lo Merezco" <${gmailUser}>`,
      to,
      subject: `🛑 Cancelación pedida #${orderId} — devolver ${total}€`,
      html,
      text: [
        `El cliente pide cancelar el pedido #${orderId} antes del envío.`,
        `Cliente: ${contact.name || '—'} | ${contact.email || '—'}`,
        `Total: ${total}€`,
        hasRedsys ? `Aprobar y devolver: ${approveUrl}` : 'Sin referencia Redsys: usa Canales.',
        `Admin: ${adminOrderUrl}`,
      ].join('\n'),
    });
    return true;
  } catch (err) {
    console.error('[admin-cancel-request] Error:', err);
    return false;
  }
}

/** Correo al cliente con el enlace para completar el pago (desde botón del admin). */
export async function sendCustomerPaymentReminderEmail(
  order: Order,
): Promise<{ ok: boolean; email?: string; error?: string }> {
  const transporter = createGmailTransporter();
  if (!transporter) {
    return { ok: false, error: 'Gmail no configurado' };
  }

  const contact = getOrderContact(order);
  const customerEmail = (contact.email || order.customer_email || '').trim();
  if (!customerEmail) {
    return { ok: false, error: 'El pedido no tiene email de cliente' };
  }

  const adminBaseUrl = getSiteUrl();
  const paymentLink = `${adminBaseUrl}/pagar/${order.order_id}`;
  const orderId = shortOrderId(order.order_id);
  const name = contact.name || 'cliente';
  const total = Number(order.total_amount ?? 0).toFixed(2);
  const gmailUser = process.env.GMAIL_USER!;

  const html = `
    <div style="font-family: sans-serif; max-width: 600px; margin: 0 auto; border: 1px solid #eee; padding: 40px; border-radius: 10px;">
      <div style="text-align: center; margin-bottom: 10px;">
        <img src="${LOGO_URL}" alt="Modas Me lo Merezco" style="width: 180px; height: auto;">
      </div>
      <h2 style="color: #000; text-transform: uppercase; font-style: italic; text-align: center;">
        Completa el pago de tu pedido <span style="color: #ff3366;">#${orderId}</span>
      </h2>
      <p style="text-align: center;">Hola <strong>${name}</strong>,</p>
      <p style="text-align: center; line-height: 1.6; color: #333;">
        Tu pedido por <strong>${total} €</strong> está pendiente de pago. Pulsa el botón para terminarlo de forma segura.
      </p>
      <div style="margin: 35px 0; text-align: center;">
        <a href="${paymentLink}" style="background: #000; color: #fff; padding: 16px 28px; text-decoration: none; border-radius: 5px; font-weight: bold; display: inline-block; text-transform: uppercase; letter-spacing: 1px;">
          Completar pago
        </a>
      </div>
      <p style="text-align: center; font-size: 12px; color: #888; word-break: break-all;">
        O copia este enlace:<br>
        <a href="${paymentLink}" style="color: #ff3366;">${paymentLink}</a>
      </p>
      <hr style="border: 0; border-top: 1px solid #eee; margin: 30px 0;" />
      <p style="font-size: 11px; color: #999; text-align: center;">
        Si no iniciaste este pedido, puedes ignorar este correo.
      </p>
    </div>
  `;

  try {
    await transporter.sendMail({
      from: `"Modas Me lo Merezco" <${gmailUser}>`,
      to: customerEmail,
      subject: `Completa el pago de tu pedido #${orderId} - Modas Me lo Merezco`,
      html,
    });
    return { ok: true, email: customerEmail };
  } catch (err) {
    console.error('[customer-payment-reminder] Error:', err);
    return {
      ok: false,
      email: customerEmail,
      error: err instanceof Error ? err.message : 'Error al enviar',
    };
  }
}

/** Cliente + admin a la vez tras confirmar el pago. */
export async function sendOrderPaidEmails(
  order: Order,
  items: OrderItem[] = [],
): Promise<{ customer: boolean; admin: boolean }> {
  const orderItems = resolveOrderItems(order, items);
  const [customerResult, adminResult] = await Promise.allSettled([
    sendCustomerOrderConfirmationEmail(order, orderItems),
    sendAdminNewOrderEmail(order, orderItems),
  ]);

  if (customerResult.status === 'rejected') {
    console.error('[order-paid-email] Error confirmación cliente:', customerResult.reason);
  }
  if (adminResult.status === 'rejected') {
    console.error('[order-paid-email] Error aviso admin:', adminResult.reason);
  }

  return {
    customer: customerResult.status === 'fulfilled',
    admin: adminResult.status === 'fulfilled',
  };
}

/** Confirmación al cliente cuando el reembolso ya está hecho. */
export async function sendCustomerRefundConfirmationEmail(
  order: Order,
  items: OrderItem[] = [],
): Promise<boolean> {
  const contact = getOrderContact(order);
  const customerEmail = (contact.email || order.customer_email || '').trim();
  if (!customerEmail) {
    console.warn('[customer-refund-email] Pedido sin email; no se envía confirmación.');
    return false;
  }

  const transporter = createGmailTransporter();
  if (!transporter) {
    console.warn('[customer-refund-email] Gmail no configurado.');
    return false;
  }

  const orderItems = resolveOrderItems(order, items);
  const orderId = shortOrderId(order.order_id);
  const total = Number(order.total_amount || 0).toFixed(2);
  const itemsHtml = orderItems.length > 0 ? buildOrderItemsEmailRows(orderItems) : '';
  const tableHead = buildOrderItemsEmailTableHead(orderItems);
  const gmailUser = process.env.GMAIL_USER!;
  const firstName = (contact.name || '').trim().split(/\s+/)[0] || '';

  const html = `
    <div style="font-family: sans-serif; max-width: 600px; margin: 0 auto; border: 1px solid #eee; padding: 40px; border-radius: 10px;">
      <div style="text-align: center; margin-bottom: 10px;">
        <img src="${LOGO_URL}" alt="Modas Me lo Merezco" style="width: 200px; height: auto;">
      </div>
      <div style="background: #ecfdf5; border: 1px solid #6ee7b7; color: #065f46; padding: 12px 16px; border-radius: 8px; text-align: center; font-size: 12px; font-weight: bold; text-transform: uppercase; letter-spacing: 0.08em; margin-bottom: 20px;">
        Devolución confirmada
      </div>
      <h1 style="color: #000; text-transform: uppercase; font-style: italic; border-bottom: 2px solid #10b981; padding-bottom: 20px; text-align: center; font-size: 22px;">
        Pedido <span style="color: #10b981;">#${orderId}</span> reembolsado
      </h1>
      <p style="text-align: center; font-size: 15px; color: #333; line-height: 1.5;">
        ${firstName ? `Hola ${firstName},` : 'Hola,'}
      </p>
      <p style="text-align: center; font-size: 14px; color: #333; line-height: 1.5;">
        Hemos <strong>cancelado tu pedido</strong> y el reembolso de <strong>${total}€</strong> ya está en marcha.
        El dinero volverá a tu mismo método de pago en unos días laborables (según tu banco).
      </p>
      ${
        orderItems.length > 0
          ? `
      <div style="margin: 30px 0;">
        <h3 style="border-bottom: 1px solid #eee; padding-bottom: 10px; text-transform: uppercase; font-size: 12px; color: #888;">Pedido cancelado</h3>
        <table style="width: 100%; border-collapse: collapse;">
          <thead>${tableHead}</thead>
          <tbody>${itemsHtml}</tbody>
        </table>
        <p style="margin-top: 16px; text-align: right; font-weight: bold; font-size: 14px;">Total reembolsado: ${total}€</p>
      </div>`
          : `
      <p style="text-align: center; font-size: 14px; font-weight: bold; margin: 24px 0;">Total reembolsado: ${total}€</p>`
      }
      <hr style="border: 0; border-top: 1px solid #eee; margin: 30px 0;" />
      <p style="font-size: 11px; color: #999; text-align: center;">
        Si tienes alguna duda, responde a este email. Gracias por confiar en Modas Me lo Merezco.
      </p>
    </div>
  `;

  try {
    await transporter.sendMail({
      from: `"Modas Me lo Merezco" <${gmailUser}>`,
      to: customerEmail,
      subject: `Devolución confirmada #${orderId} — ${total}€`,
      html,
      text: [
        firstName ? `Hola ${firstName},` : 'Hola,',
        `Hemos cancelado el pedido #${orderId} y reembolsado ${total}€.`,
        'El dinero volverá a tu mismo método de pago en unos días laborables.',
      ].join('\n'),
    });
    return true;
  } catch (err) {
    console.error('[customer-refund-email] Error:', err);
    return false;
  }
}

/** Aviso al admin cuando el reembolso Redsys ya está hecho. */
export async function sendAdminRefundConfirmationEmail(
  order: Order,
): Promise<boolean> {
  const transporter = createGmailTransporter();
  if (!transporter) {
    console.warn('[admin-refund-email] Gmail no configurado.');
    return false;
  }

  const to = getAdminOrderNotifyEmail();
  const adminBaseUrl = getSiteUrl();
  const orderId = shortOrderId(order.order_id);
  const contact = getOrderContact(order);
  const adminOrderUrl = buildAdminOrderUrl(adminBaseUrl, order.order_id);
  const total = Number(order.total_amount || 0).toFixed(2);
  const gmailUser = process.env.GMAIL_USER!;
  const redsysRef = order.redsys_order?.trim() || '—';

  const html = `
    <div style="font-family: sans-serif; max-width: 600px; margin: 0 auto; border: 1px solid #a7f3d0; padding: 40px; border-radius: 10px; background: #ffffff;">
      <div style="text-align: center; margin-bottom: 20px;">
        <img src="${LOGO_URL}" alt="Modas Me lo Merezco" style="width: 180px; height: auto;">
      </div>
      <div style="background: #ecfdf5; border: 1px solid #34d399; color: #065f46; padding: 12px 16px; border-radius: 8px; text-align: center; font-size: 12px; font-weight: bold; text-transform: uppercase; letter-spacing: 0.08em; margin-bottom: 20px;">
        Devolución completada (Redsys)
      </div>
      <h1 style="color: #000; text-transform: uppercase; font-style: italic; text-align: center; font-size: 22px;">
        Pedido <span style="color: #059669;">#${orderId}</span>
      </h1>
      <p style="text-align: center; font-size: 14px; color: #333; line-height: 1.5;">
        El reembolso de <strong>${total}€</strong> se ha ejecutado y el pedido queda <strong>cancelado</strong>.
      </p>
      <div style="background: #ecfdf5; border: 1px solid #a7f3d0; padding: 20px; border-radius: 8px; margin: 24px 0; font-size: 14px;">
        <p style="margin: 4px 0;"><strong>Cliente:</strong> ${contact.name || '—'}</p>
        <p style="margin: 4px 0;"><strong>Email:</strong> ${contact.email || '—'}</p>
        <p style="margin: 4px 0;"><strong>Teléfono:</strong> ${contact.phone || '—'}</p>
        <p style="margin: 4px 0;"><strong>Total reembolsado:</strong> ${total}€</p>
        <p style="margin: 4px 0;"><strong>Ref. Redsys:</strong> ${redsysRef}</p>
      </div>
      <div style="text-align: center; margin-top: 16px;">
        <a href="${adminOrderUrl}" style="background: #059669; color: #fff; padding: 14px 24px; text-decoration: none; border-radius: 8px; font-weight: bold; display: inline-block; text-transform: uppercase; letter-spacing: 1px; font-size: 11px;">
          Ver pedido en admin
        </a>
      </div>
    </div>
  `;

  try {
    await transporter.sendMail({
      from: `"Modas Me lo Merezco" <${gmailUser}>`,
      to,
      subject: `✅ Devolución hecha #${orderId} — ${total}€`,
      html,
      text: [
        `Devolución completada del pedido #${orderId}.`,
        `Cliente: ${contact.name || '—'} | ${contact.email || '—'}`,
        `Total: ${total}€`,
        `Ref. Redsys: ${redsysRef}`,
        `Admin: ${adminOrderUrl}`,
      ].join('\n'),
    });
    return true;
  } catch (err) {
    console.error('[admin-refund-email] Error:', err);
    return false;
  }
}

/** Tras reembolso OK: avisa al cliente y al admin (no bloquea si falla el correo). */
export async function sendRefundConfirmationEmails(
  order: Order,
  items: OrderItem[] = [],
): Promise<{ customer: boolean; admin: boolean }> {
  const orderItems = resolveOrderItems(order, items);
  const [customerResult, adminResult] = await Promise.allSettled([
    sendCustomerRefundConfirmationEmail(order, orderItems),
    sendAdminRefundConfirmationEmail(order),
  ]);

  if (customerResult.status === 'rejected') {
    console.error('[refund-email] Error confirmación cliente:', customerResult.reason);
  }
  if (adminResult.status === 'rejected') {
    console.error('[refund-email] Error aviso admin:', adminResult.reason);
  }

  return {
    customer:
      customerResult.status === 'fulfilled' ? Boolean(customerResult.value) : false,
    admin: adminResult.status === 'fulfilled' ? Boolean(adminResult.value) : false,
  };
}
