import type { VercelRequest, VercelResponse } from '@vercel/node';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { Order, OrderItem } from '../src/types/index.js';
import {
  sendAdminCancelRequestEmail,
  sendAdminNewOrderEmail,
  sendAdminUnpaidOrdersEmail,
  sendCustomerPaymentReminderEmail,
  sendRefundConfirmationEmails,
  verifyApproveCancelRefundToken,
  verifyPaymentReminderToken,
  verifyRequestCancelToken,
} from '../src/lib/emails/adminNewOrderNotification.js';
import { canCustomerRequestCancel } from '../src/lib/orderCancel.js';
import { isOrderPaid } from '../src/lib/orderPayment.js';
import { getOrderContact } from '../src/lib/orderContact.js';
import { handleAdminAnalytics, requireAdmin } from './_adminAnalytics.js';
import { refundViaRedsys } from './_redsysRefund.js';
import { handleReturns } from './_returns.js';

const UNPAID_RETRY_WINDOW_MS = 2 * 60 * 60 * 1000; // 2 horas
const UNPAID_DIGEST_AGE_MS = 30 * 60 * 1000; // 30 minutos

function getSupabase(): SupabaseClient | null {
  const supabaseUrl = process.env.VITE_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !serviceKey) return null;
  return createClient(supabaseUrl, serviceKey);
}

function isVercelCron(req: VercelRequest): boolean {
  if (req.headers['x-vercel-cron'] === '1') return true;
  const cronSecret = process.env.CRON_SECRET?.trim();
  if (!cronSecret) return false;
  const auth = String(req.headers.authorization || '');
  return auth === `Bearer ${cronSecret}`;
}

function orderTimeMs(order: Order): number {
  const raw =
    (order as Order & { order_date?: string }).order_date || order.created_at || '';
  const ms = Date.parse(raw);
  return Number.isFinite(ms) ? ms : 0;
}

async function notifyUnpaidGroup(
  supabase: SupabaseClient,
  orders: Order[],
): Promise<boolean> {
  if (!orders.length) return false;

  // Solo avisamos pedidos que aún no tenían flag (protección de carrera).
  const ids = orders.map((o) => o.order_id);
  const { data: claimable, error } = await supabase
    .from('orders')
    .update({ admin_unpaid_notified_at: new Date().toISOString() })
    .in('order_id', ids)
    .eq('order_status', 'Pending')
    .eq('payment_status', 'pending')
    .is('admin_unpaid_notified_at', null)
    .select('order_id');

  if (error) {
    console.error('[notify-admin-order] Error reclamando pedidos unpaid:', error);
    return false;
  }

  const claimedIds = new Set((claimable || []).map((row) => row.order_id as string));
  const toNotify = orders.filter((o) => claimedIds.has(o.order_id));
  if (!toNotify.length) return false;

  const sent = await sendAdminUnpaidOrdersEmail(toNotify);
  if (!sent) {
    // Revertir flag para reintentar en el próximo ciclo.
    await supabase
      .from('orders')
      .update({ admin_unpaid_notified_at: null })
      .in('order_id', toNotify.map((o) => o.order_id));
    return false;
  }

  console.log(
    '[notify-admin-order] Aviso unpaid enviado:',
    toNotify.map((o) => o.order_id).join(', '),
  );
  return true;
}

/**
 * Tras crear un pedido: si el mismo email ya tiene ≥2 pendientes en 2h
 * sin avisar, manda un correo agrupado.
 */
async function handleCheckUnpaid(
  supabase: SupabaseClient,
  orderId: string,
): Promise<{ notified: boolean; count: number }> {
  const { data: order, error } = await supabase
    .from('orders')
    .select('*, customer:customers(name, surname, email, phone)')
    .eq('order_id', orderId)
    .maybeSingle();

  if (error || !order) {
    return { notified: false, count: 0 };
  }

  const typed = order as Order;
  if (typed.order_status !== 'Pending' || typed.payment_status !== 'pending') {
    return { notified: false, count: 0 };
  }
  if (typed.admin_unpaid_notified_at) {
    return { notified: false, count: 0 };
  }

  const email = (typed.customer_email || typed.customer?.email || '')
    .toLowerCase()
    .trim();
  if (!email) {
    return { notified: false, count: 0 };
  }

  const sinceIso = new Date(Date.now() - UNPAID_RETRY_WINDOW_MS).toISOString();
  const { data: siblings, error: siblingsError } = await supabase
    .from('orders')
    .select('*, customer:customers(name, surname, email, phone)')
    .eq('order_status', 'Pending')
    .eq('payment_status', 'pending')
    .ilike('customer_email', email)
    .is('admin_unpaid_notified_at', null)
    .gte('order_date', sinceIso)
    .order('order_date', { ascending: false });

  if (siblingsError) {
    console.error('[notify-admin-order] Error buscando reintentos unpaid:', siblingsError);
    return { notified: false, count: 0 };
  }

  const group = (siblings || []) as Order[];
  if (group.length < 2) {
    return { notified: false, count: group.length };
  }

  const notified = await notifyUnpaidGroup(supabase, group);
  return { notified, count: group.length };
}

/**
 * Digest diario: pedidos Pending/pending con >30 min y sin aviso.
 * Agrupa por customer_email y envía un correo por cliente.
 */
async function handleUnpaidDigest(
  supabase: SupabaseClient,
): Promise<{ groups: number; notified: number }> {
  const cutoffIso = new Date(Date.now() - UNPAID_DIGEST_AGE_MS).toISOString();
  const { data: rows, error } = await supabase
    .from('orders')
    .select('*, customer:customers(name, surname, email, phone)')
    .eq('order_status', 'Pending')
    .eq('payment_status', 'pending')
    .is('admin_unpaid_notified_at', null)
    .lt('order_date', cutoffIso)
    .order('order_date', { ascending: false })
    .limit(100);

  if (error) {
    console.error('[notify-admin-order] Error en digest unpaid:', error);
    throw error;
  }

  const orders = (rows || []) as Order[];
  if (!orders.length) {
    return { groups: 0, notified: 0 };
  }

  const byEmail = new Map<string, Order[]>();
  for (const order of orders) {
    const email = (order.customer_email || order.customer?.email || 'unknown')
      .toLowerCase()
      .trim();
    const list = byEmail.get(email) || [];
    list.push(order);
    byEmail.set(email, list);
  }

  let notified = 0;
  for (const group of byEmail.values()) {
    const sorted = [...group].sort((a, b) => orderTimeMs(b) - orderTimeMs(a));
    if (await notifyUnpaidGroup(supabase, sorted)) {
      notified += 1;
    }
  }

  return { groups: byEmail.size, notified };
}

function firstQuery(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return String(value[0] || '').trim();
  return String(value || '').trim();
}

function htmlPage(title: string, body: string, ok: boolean): string {
  const color = ok ? '#059669' : '#b45309';
  return `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${title}</title>
</head>
<body style="font-family: system-ui, sans-serif; background:#fafafa; margin:0; padding:40px 16px;">
  <div style="max-width:480px;margin:0 auto;background:#fff;border:1px solid #eee;border-radius:12px;padding:32px;text-align:center;">
    <p style="margin:0 0 8px 0;font-size:11px;letter-spacing:.12em;text-transform:uppercase;color:#888;">Modas Me lo Merezco</p>
    <h1 style="margin:0 0 16px 0;font-size:22px;color:${color};">${title}</h1>
    <p style="margin:0;color:#333;line-height:1.5;">${body}</p>
  </div>
</body>
</html>`;
}

async function handleSendPaymentReminder(
  req: VercelRequest,
  res: VercelResponse,
): Promise<void> {
  const orderId = firstQuery(req.query.orderId as string | string[] | undefined);
  const token = firstQuery(req.query.token as string | string[] | undefined);

  if (!orderId || !token || !verifyPaymentReminderToken(orderId, token)) {
    res.status(403).setHeader('Content-Type', 'text/html; charset=utf-8');
    res.send(
      htmlPage(
        'Enlace no válido',
        'Este enlace ha caducado o no es correcto. Abre el pedido en el admin y envía el aviso desde ahí.',
        false,
      ),
    );
    return;
  }

  const supabase = getSupabase();
  if (!supabase) {
    res.status(500).setHeader('Content-Type', 'text/html; charset=utf-8');
    res.send(htmlPage('Error', 'Base de datos no configurada.', false));
    return;
  }

  const { data: order, error } = await supabase
    .from('orders')
    .select('*, customer:customers(name, surname, email, phone)')
    .eq('order_id', orderId)
    .maybeSingle();

  if (error || !order) {
    res.status(404).setHeader('Content-Type', 'text/html; charset=utf-8');
    res.send(htmlPage('Pedido no encontrado', 'No encontramos ese pedido.', false));
    return;
  }

  const typed = order as Order;
  if (isOrderPaid(typed) || typed.order_status === 'Cancelled') {
    res.status(200).setHeader('Content-Type', 'text/html; charset=utf-8');
    res.send(
      htmlPage(
        'No hace falta avisar',
        'Este pedido ya está pagado o cancelado. No se ha enviado ningún correo al cliente.',
        true,
      ),
    );
    return;
  }

  const contact = getOrderContact(typed);
  if (!(contact.email || typed.customer_email)) {
    res.status(400).setHeader('Content-Type', 'text/html; charset=utf-8');
    res.send(
      htmlPage(
        'Sin email de cliente',
        'Este pedido no tiene correo de cliente; no se puede enviar el aviso.',
        false,
      ),
    );
    return;
  }

  const result = await sendCustomerPaymentReminderEmail(typed);
  if (result.ok === false) {
    res.status(500).setHeader('Content-Type', 'text/html; charset=utf-8');
    res.send(
      htmlPage(
        'No se pudo enviar',
        result.error || 'Error desconocido al enviar el correo.',
        false,
      ),
    );
    return;
  }

  res.status(200).setHeader('Content-Type', 'text/html; charset=utf-8');
  res.send(
    htmlPage(
      'Aviso enviado',
      `Se ha enviado el correo de pago a <strong>${result.email}</strong>.`,
      true,
    ),
  );
}

async function markCancelRequestedAndNotifyAdmin(
  supabase: SupabaseClient,
  order: Order,
): Promise<{ ok: true; already?: boolean } | { ok: false; error: string }> {
  if (!canCustomerRequestCancel(order)) {
    return {
      ok: false,
      error: 'Este pedido ya no se puede cancelar desde la web (enviado, cancelado o no pagado).',
    };
  }

  if (order.cancel_requested_at) {
    return { ok: true, already: true };
  }

  const now = new Date().toISOString();
  const { data: updated, error } = await supabase
    .from('orders')
    .update({ cancel_requested_at: now })
    .eq('order_id', order.order_id)
    .is('cancel_requested_at', null)
    .select('*, customer:customers(name, surname, email, phone)')
    .maybeSingle();

  if (error) {
    console.error('[notify-admin-order] cancel request update', error);
    return { ok: false, error: 'No se pudo registrar la solicitud' };
  }

  const toNotify = (updated as Order | null) || { ...order, cancel_requested_at: now };
  const sent = await sendAdminCancelRequestEmail(toNotify);
  if (!sent) {
    return { ok: false, error: 'Solicitud guardada, pero no se pudo avisar al admin por email' };
  }
  return { ok: true };
}

async function executeOrderRefund(
  supabase: SupabaseClient,
  order: Order,
): Promise<{ ok: true; order: Order } | { ok: false; status: number; message: string }> {
  const paymentStatus = String(order.payment_status || '').toLowerCase();
  if (paymentStatus === 'refunded') {
    return { ok: false, status: 400, message: 'Este pedido ya está reembolsado' };
  }
  if (!isOrderPaid(order)) {
    return { ok: false, status: 400, message: 'Solo se pueden devolver pedidos pagados' };
  }

  const redsysOrder = String(order.redsys_order || '').trim();
  if (!redsysOrder) {
    return {
      ok: false,
      status: 400,
      message:
        'Este pedido no tiene referencia Redsys. Haz la devolución en Canales y cancélalo en el admin.',
    };
  }

  const refund = await refundViaRedsys({
    redsysOrder,
    amountEuros: Number(order.total_amount || 0),
  });
  if (refund.ok === false) {
    return { ok: false, status: 502, message: refund.error };
  }

  const { data: updated, error: updateError } = await supabase
    .from('orders')
    .update({
      payment_status: 'refunded',
      order_status: 'Cancelled',
      cancel_requested_at: order.cancel_requested_at || new Date().toISOString(),
    })
    .eq('order_id', order.order_id)
    .select('*, customer:customers(name, surname, email, phone)')
    .maybeSingle();

  if (updateError || !updated) {
    return {
      ok: false,
      status: 500,
      message:
        'La devolución en Redsys parece OK, pero no se pudo actualizar el pedido. Revísalo en Canales.',
    };
  }

  const refunded = updated as Order;
  try {
    await sendRefundConfirmationEmails(refunded);
  } catch (err) {
    console.error('[notify-admin-order] emails de devolución', err);
  }

  return { ok: true, order: refunded };
}

async function handleRequestCancel(
  req: VercelRequest,
  res: VercelResponse,
): Promise<void> {
  const orderId = firstQuery(req.query.orderId as string | string[] | undefined);
  const token = firstQuery(req.query.token as string | string[] | undefined);

  if (!orderId || !token || !verifyRequestCancelToken(orderId, token)) {
    res.status(403).setHeader('Content-Type', 'text/html; charset=utf-8');
    res.send(
      htmlPage(
        'Enlace no válido',
        'Este enlace ha caducado o no es correcto. Si necesitas cancelar, escribe a la tienda o entra en tu cuenta.',
        false,
      ),
    );
    return;
  }

  const supabase = getSupabase();
  if (!supabase) {
    res.status(500).setHeader('Content-Type', 'text/html; charset=utf-8');
    res.send(htmlPage('Error', 'Base de datos no configurada.', false));
    return;
  }

  const { data: order, error } = await supabase
    .from('orders')
    .select('*, customer:customers(name, surname, email, phone)')
    .eq('order_id', orderId)
    .maybeSingle();

  if (error || !order) {
    res.status(404).setHeader('Content-Type', 'text/html; charset=utf-8');
    res.send(htmlPage('Pedido no encontrado', 'No encontramos ese pedido.', false));
    return;
  }

  const result = await markCancelRequestedAndNotifyAdmin(supabase, order as Order);
  if (result.ok === false) {
    res.status(400).setHeader('Content-Type', 'text/html; charset=utf-8');
    res.send(htmlPage('No se pudo solicitar', result.error, false));
    return;
  }

  res.status(200).setHeader('Content-Type', 'text/html; charset=utf-8');
  res.send(
    htmlPage(
      result.already ? 'Solicitud ya enviada' : 'Solicitud enviada',
      result.already
        ? 'Ya habías pedido la cancelación. La tienda lo está gestionando y te devolverá el dinero cuando lo aprueben.'
        : 'Hemos avisado a la tienda. Revisarán tu pedido y, si aún no se ha enviado, te devolverán el dinero.',
      true,
    ),
  );
}

async function handleApproveCancelRefund(
  req: VercelRequest,
  res: VercelResponse,
): Promise<void> {
  const orderId = firstQuery(req.query.orderId as string | string[] | undefined);
  const token = firstQuery(req.query.token as string | string[] | undefined);

  if (!orderId || !token || !verifyApproveCancelRefundToken(orderId, token)) {
    res.status(403).setHeader('Content-Type', 'text/html; charset=utf-8');
    res.send(
      htmlPage(
        'Enlace no válido',
        'Este enlace ha caducado o no es correcto. Abre el pedido en el admin y usa «Devolver dinero».',
        false,
      ),
    );
    return;
  }

  const supabase = getSupabase();
  if (!supabase) {
    res.status(500).setHeader('Content-Type', 'text/html; charset=utf-8');
    res.send(htmlPage('Error', 'Base de datos no configurada.', false));
    return;
  }

  const { data: order, error } = await supabase
    .from('orders')
    .select('*, customer:customers(name, surname, email, phone)')
    .eq('order_id', orderId)
    .maybeSingle();

  if (error || !order) {
    res.status(404).setHeader('Content-Type', 'text/html; charset=utf-8');
    res.send(htmlPage('Pedido no encontrado', 'No encontramos ese pedido.', false));
    return;
  }

  const result = await executeOrderRefund(supabase, order as Order);
  if (result.ok === false) {
    res.status(result.status).setHeader('Content-Type', 'text/html; charset=utf-8');
    res.send(htmlPage('No se pudo devolver', result.message, false));
    return;
  }

  const shortId = orderId.split('-')[0].toUpperCase();
  res.status(200).setHeader('Content-Type', 'text/html; charset=utf-8');
  res.send(
    htmlPage(
      'Devolución hecha',
      `Se ha reembolsado el pedido <strong>#${shortId}</strong> y queda cancelado.`,
      true,
    ),
  );
}

/**
 * POST: aviso de nuevo pedido al admin, check-unpaid, refund, request-cancel, returns.
 * GET: botones email (reminder/cancel/approve), digest unpaid (cron), analíticas o returns.
 * Un solo endpoint para no superar el límite Hobby (máx. 12 functions).
 */
export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
  res.setHeader(
    'Access-Control-Allow-Headers',
    'Authorization, Content-Type, Accept'
  );

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  // /api/returns → rewrite a este handler (?handler=returns)
  if (firstQuery(req.query.handler as string | string[] | undefined) === 'returns') {
    return handleReturns(req, res);
  }

  if (req.method === 'GET') {
    const action = firstQuery(req.query.action as string | string[] | undefined);
    if (action === 'send-payment-reminder') {
      try {
        await handleSendPaymentReminder(req, res);
      } catch (error) {
        console.error('[notify-admin-order] send-payment-reminder', error);
        res.status(500).setHeader('Content-Type', 'text/html; charset=utf-8');
        res.send(
          htmlPage(
            'Error',
            error instanceof Error ? error.message : 'Error al enviar el aviso',
            false,
          ),
        );
      }
      return;
    }

    if (action === 'request-cancel') {
      try {
        await handleRequestCancel(req, res);
      } catch (error) {
        console.error('[notify-admin-order] request-cancel', error);
        res.status(500).setHeader('Content-Type', 'text/html; charset=utf-8');
        res.send(
          htmlPage(
            'Error',
            error instanceof Error ? error.message : 'Error al solicitar cancelación',
            false,
          ),
        );
      }
      return;
    }

    if (action === 'approve-cancel-refund') {
      try {
        await handleApproveCancelRefund(req, res);
      } catch (error) {
        console.error('[notify-admin-order] approve-cancel-refund', error);
        res.status(500).setHeader('Content-Type', 'text/html; charset=utf-8');
        res.send(
          htmlPage(
            'Error',
            error instanceof Error ? error.message : 'Error al aprobar la devolución',
            false,
          ),
        );
      }
      return;
    }

    if (isVercelCron(req)) {
      const supabase = getSupabase();
      if (!supabase) {
        return res.status(500).json({ message: 'Base de datos no configurada' });
      }
      try {
        const result = await handleUnpaidDigest(supabase);
        return res.status(200).json({ success: true, job: 'unpaid-digest', ...result });
      } catch (error) {
        console.error('[notify-admin-order] unpaid-digest', error);
        return res.status(500).json({
          success: false,
          error: error instanceof Error ? error.message : 'Error en digest unpaid',
        });
      }
    }
    return handleAdminAnalytics(req, res);
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ message: 'Method not allowed' });
  }

  const action = String(req.body?.action || '').trim();
  const orderId = String(req.body?.orderId || '').trim();

  const supabase = getSupabase();
  if (!supabase) {
    return res.status(500).json({ message: 'Base de datos no configurada' });
  }

  try {
    if (action === 'check-unpaid') {
      if (!orderId) {
        return res.status(400).json({ message: 'Falta orderId' });
      }
      const result = await handleCheckUnpaid(supabase, orderId);
      return res.status(200).json({ success: true, ...result });
    }

    if (action === 'request-cancel') {
      if (!orderId) {
        return res.status(400).json({ message: 'Falta orderId' });
      }

      const { data: order, error: orderError } = await supabase
        .from('orders')
        .select('*, customer:customers(name, surname, email, phone)')
        .eq('order_id', orderId)
        .maybeSingle();

      if (orderError || !order) {
        return res.status(404).json({ message: 'Pedido no encontrado' });
      }

      const typed = order as Order;
      const authHeader = req.headers.authorization;
      if (authHeader?.startsWith('Bearer ')) {
        const token = authHeader.slice(7).trim();
        const { data: userData, error: userError } = await supabase.auth.getUser(token);
        if (userError || !userData.user) {
          return res.status(401).json({ message: 'Sesión inválida' });
        }
        const userEmail = (userData.user.email || '').toLowerCase().trim();
        const orderEmail = (typed.customer_email || typed.customer?.email || '')
          .toLowerCase()
          .trim();
        const ownsByEmail = Boolean(userEmail && orderEmail && userEmail === orderEmail);
        const ownsById = Boolean(
          typed.customer_id && userData.user.id && typed.customer_id === userData.user.id,
        );
        if (!ownsByEmail && !ownsById) {
          return res.status(403).json({ message: 'No puedes cancelar este pedido' });
        }
      }
      // Sin sesión: el UUID del pedido (de la página de confirmación) actúa como capacidad.

      const result = await markCancelRequestedAndNotifyAdmin(supabase, typed);
      if (result.ok === false) {
        return res.status(400).json({ message: result.error });
      }
      return res.status(200).json({ success: true, already: Boolean(result.already) });
    }

    if (action === 'refund') {
      const auth = await requireAdmin(req);
      if (auth.ok === false) {
        return res.status(auth.status).json({ message: auth.message });
      }
      if (!orderId) {
        return res.status(400).json({ message: 'Falta orderId' });
      }

      const { data: order, error: orderError } = await supabase
        .from('orders')
        .select('*, customer:customers(name, surname, email, phone)')
        .eq('order_id', orderId)
        .maybeSingle();

      if (orderError || !order) {
        return res.status(404).json({ message: 'Pedido no encontrado' });
      }

      const result = await executeOrderRefund(supabase, order as Order);
      if (result.ok === false) {
        return res.status(result.status).json({ success: false, message: result.message });
      }

      return res.status(200).json({
        success: true,
        order: result.order,
      });
    }

    if (!orderId) {
      return res.status(400).json({ message: 'Falta orderId' });
    }

    const { data: order, error: orderError } = await supabase
      .from('orders')
      .select('*')
      .eq('order_id', orderId)
      .maybeSingle();

    if (orderError || !order) {
      return res.status(404).json({ message: 'Pedido no encontrado' });
    }

    const { data: itemsRows } = await supabase
      .from('order_items')
      .select('*')
      .eq('order_id', orderId);

    const items: OrderItem[] =
      itemsRows && itemsRows.length > 0
        ? itemsRows
        : Array.isArray((order as Order).items)
          ? (order as Order).items
          : [];

    await sendAdminNewOrderEmail(order as Order, items);

    return res.status(200).json({ success: true });
  } catch (error) {
    console.error('[notify-admin-order]', error);
    return res.status(500).json({
      success: false,
      error: error instanceof Error ? error.message : 'Error al enviar aviso',
    });
  }
}
