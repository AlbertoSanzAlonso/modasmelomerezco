import nodemailer from 'nodemailer';
import type { Order, ReturnRequest, ReturnRequestItem } from '../../types/index.js';
import { getOrderContact } from '../orderContact.js';
import { RETURN_REASON_LABELS, computeReturnRefundAmount } from '../orderReturn.js';
import {
  buildApproveReturnUrl,
  buildRejectReturnUrl,
  buildReturnShipPageUrl,
} from '../returnTokens.js';
import { getAdminOrderNotifyEmail, getSiteUrl } from './adminNewOrderNotification.js';

const LOGO_URL = 'https://www.modasmelomerezco.es/logo.png';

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

function shortOrderId(orderId: string): string {
  return orderId.split('-')[0].toUpperCase();
}

function itemsRowsHtml(items: ReturnRequestItem[]): string {
  return items
    .map((item) => {
      const line = (Number(item.unit_price) * Number(item.quantity)).toFixed(2);
      const variant = [item.size, item.color].filter(Boolean).join(' · ');
      return `<tr>
        <td style="padding:8px 0;border-bottom:1px solid #eee;font-size:13px;">
          ${item.quantity}× ${item.name}${variant ? ` <span style="color:#888">(${variant})</span>` : ''}
        </td>
        <td style="padding:8px 0;border-bottom:1px solid #eee;text-align:right;font-size:13px;">${line} €</td>
      </tr>`;
    })
    .join('');
}

function adminOrderUrl(siteUrl: string, orderId: string): string {
  return `${siteUrl}/admin?tab=orders&order=${encodeURIComponent(orderId)}`;
}

/** Aviso a la propietaria: nueva solicitud de devolución. */
export async function sendAdminReturnRequestEmail(
  order: Order,
  returnRequest: ReturnRequest,
  items: ReturnRequestItem[],
): Promise<boolean> {
  const transporter = createGmailTransporter();
  if (!transporter) {
    console.warn('[return-email] Gmail no configurado (admin request).');
    return false;
  }

  const siteUrl = getSiteUrl();
  const orderId = shortOrderId(order.order_id);
  const contact = getOrderContact(order);
  const amount = computeReturnRefundAmount(items).toFixed(2);
  const reasonLabel = RETURN_REASON_LABELS[returnRequest.reason] || returnRequest.reason;
  const approveUrl = buildApproveReturnUrl(siteUrl, order.order_id, returnRequest.id);
  const rejectUrl = buildRejectReturnUrl(siteUrl, order.order_id, returnRequest.id);
  const gmailUser = process.env.GMAIL_USER!;

  const html = `
    <div style="font-family:sans-serif;max-width:600px;margin:0 auto;border:1px solid #eee;padding:32px;border-radius:10px;">
      <div style="text-align:center;margin-bottom:16px;">
        <img src="${LOGO_URL}" alt="Modas Me lo Merezco" style="width:160px;height:auto;">
      </div>
      <h2 style="text-align:center;text-transform:uppercase;font-style:italic;">
        Solicitud de devolución <span style="color:#ff3366;">#${orderId}</span>
      </h2>
      <p>El cliente <strong>${contact.name || contact.email || '—'}</strong>
        (${contact.email || order.customer_email || 'sin email'}) ha solicitado una devolución.</p>
      <p><strong>Motivo:</strong> ${reasonLabel}</p>
      ${returnRequest.customer_notes ? `<p><strong>Notas:</strong> ${returnRequest.customer_notes}</p>` : ''}
      <table style="width:100%;border-collapse:collapse;margin:20px 0;">
        ${itemsRowsHtml(items)}
      </table>
      <p style="text-align:right;font-weight:bold;">Importe estimado: ${amount} €</p>
      <p style="font-size:13px;color:#666;">El reembolso se hará cuando marques los artículos como recibidos y pulses devolver dinero en el admin.</p>
      <div style="margin:28px 0;text-align:center;">
        <a href="${approveUrl}" style="background:#111;color:#fff;padding:14px 22px;text-decoration:none;border-radius:6px;font-weight:bold;display:inline-block;margin:6px;font-size:12px;text-transform:uppercase;">Aprobar</a>
        <a href="${rejectUrl}" style="background:#fff;color:#111;padding:14px 22px;text-decoration:none;border-radius:6px;font-weight:bold;display:inline-block;margin:6px;font-size:12px;text-transform:uppercase;border:1px solid #111;">Rechazar</a>
      </div>
      <p style="text-align:center;font-size:12px;">
        <a href="${adminOrderUrl(siteUrl, order.order_id)}" style="color:#ff3366;">Abrir pedido en admin</a>
      </p>
    </div>
  `;

  await transporter.sendMail({
    from: `"Modas Me lo Merezco" <${gmailUser}>`,
    to: getAdminOrderNotifyEmail(),
    subject: `Devolución solicitada #${orderId} — ${amount}€`,
    html,
  });
  return true;
}

export async function sendCustomerReturnRequestedEmail(
  order: Order,
  returnRequest: ReturnRequest,
  items: ReturnRequestItem[],
): Promise<boolean> {
  const transporter = createGmailTransporter();
  if (!transporter) return false;

  const contact = getOrderContact(order);
  const email = (contact.email || order.customer_email || '').trim();
  if (!email) return false;

  const orderId = shortOrderId(order.order_id);
  const amount = computeReturnRefundAmount(items).toFixed(2);
  const gmailUser = process.env.GMAIL_USER!;

  const html = `
    <div style="font-family:sans-serif;max-width:600px;margin:0 auto;border:1px solid #eee;padding:32px;border-radius:10px;">
      <div style="text-align:center;margin-bottom:16px;">
        <img src="${LOGO_URL}" alt="Modas Me lo Merezco" style="width:160px;height:auto;">
      </div>
      <h2 style="text-align:center;">Hemos recibido tu solicitud de devolución</h2>
      <p style="text-align:center;">Pedido <strong>#${orderId}</strong> · Importe estimado <strong>${amount} €</strong></p>
      <table style="width:100%;border-collapse:collapse;margin:20px 0;">${itemsRowsHtml(items)}</table>
      <p style="text-align:center;color:#555;font-size:14px;line-height:1.5;">
        La tienda revisará tu solicitud y te avisaremos por email cuando la aprueben o rechacen.
        El reembolso se realizará cuando recibamos los artículos.
      </p>
    </div>
  `;

  await transporter.sendMail({
    from: `"Modas Me lo Merezco" <${gmailUser}>`,
    to: email,
    subject: `Solicitud de devolución #${orderId} recibida`,
    html,
  });
  return true;
}

export async function sendCustomerReturnDecisionEmail(
  order: Order,
  returnRequest: ReturnRequest,
  approved: boolean,
): Promise<boolean> {
  const transporter = createGmailTransporter();
  if (!transporter) return false;

  const contact = getOrderContact(order);
  const email = (contact.email || order.customer_email || '').trim();
  if (!email) return false;

  const siteUrl = getSiteUrl();
  const orderId = shortOrderId(order.order_id);
  const shipUrl = buildReturnShipPageUrl(siteUrl, order.order_id);
  const gmailUser = process.env.GMAIL_USER!;
  const notes = returnRequest.admin_notes?.trim();

  const html = approved
    ? `
    <div style="font-family:sans-serif;max-width:600px;margin:0 auto;border:1px solid #eee;padding:32px;border-radius:10px;">
      <div style="text-align:center;margin-bottom:16px;">
        <img src="${LOGO_URL}" alt="Modas Me lo Merezco" style="width:160px;height:auto;">
      </div>
      <h2 style="text-align:center;color:#111;">Devolución aprobada — #${orderId}</h2>
      <p style="text-align:center;line-height:1.6;color:#444;">
        Elige un punto Nacex donde dejar el paquete y descarga la etiqueta de devolución.
        Los gastos de envío de la devolución corren a tu cargo (salvo producto defectuoso).
      </p>
      ${notes ? `<p style="text-align:center;font-size:13px;color:#666;"><em>${notes}</em></p>` : ''}
      <div style="margin:28px 0;text-align:center;">
        <a href="${shipUrl}" style="background:#111;color:#fff;padding:14px 24px;text-decoration:none;border-radius:6px;font-weight:bold;display:inline-block;text-transform:uppercase;font-size:12px;letter-spacing:1px;">
          Elegir punto y etiqueta
        </a>
      </div>
    </div>`
    : `
    <div style="font-family:sans-serif;max-width:600px;margin:0 auto;border:1px solid #eee;padding:32px;border-radius:10px;">
      <div style="text-align:center;margin-bottom:16px;">
        <img src="${LOGO_URL}" alt="Modas Me lo Merezco" style="width:160px;height:auto;">
      </div>
      <h2 style="text-align:center;">Devolución no aprobada — #${orderId}</h2>
      <p style="text-align:center;line-height:1.6;color:#444;">
        ${notes || 'Tu solicitud de devolución no ha podido ser aceptada. Si tienes dudas, responde a este correo.'}
      </p>
    </div>`;

  await transporter.sendMail({
    from: `"Modas Me lo Merezco" <${gmailUser}>`,
    to: email,
    subject: approved
      ? `Devolución aprobada #${orderId} — elige punto Nacex`
      : `Devolución no aprobada #${orderId}`,
    html,
  });
  return true;
}

export async function sendCustomerReturnRefundEmail(
  order: Order,
  amount: number,
  items: ReturnRequestItem[],
): Promise<boolean> {
  const transporter = createGmailTransporter();
  if (!transporter) return false;

  const contact = getOrderContact(order);
  const email = (contact.email || order.customer_email || '').trim();
  if (!email) return false;

  const orderId = shortOrderId(order.order_id);
  const gmailUser = process.env.GMAIL_USER!;

  const html = `
    <div style="font-family:sans-serif;max-width:600px;margin:0 auto;border:1px solid #eee;padding:32px;border-radius:10px;">
      <div style="text-align:center;margin-bottom:16px;">
        <img src="${LOGO_URL}" alt="Modas Me lo Merezco" style="width:160px;height:auto;">
      </div>
      <h2 style="text-align:center;">Reembolso confirmado — #${orderId}</h2>
      <p style="text-align:center;">Hemos recibido tus artículos y reembolsado <strong>${amount.toFixed(2)} €</strong>.</p>
      <table style="width:100%;border-collapse:collapse;margin:20px 0;">${itemsRowsHtml(items)}</table>
      <p style="text-align:center;font-size:13px;color:#666;">El importe volverá al mismo método de pago en unos días laborables.</p>
    </div>
  `;

  await transporter.sendMail({
    from: `"Modas Me lo Merezco" <${gmailUser}>`,
    to: email,
    subject: `Reembolso #${orderId}: ${amount.toFixed(2)}€`,
    html,
  });
  return true;
}

