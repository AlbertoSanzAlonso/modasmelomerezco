import type { VercelRequest, VercelResponse } from '@vercel/node';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { Order, ReturnDropoffPoint, ReturnRequest, ReturnRequestItem } from '../src/types/index.js';
import { requireAdmin } from './_adminAnalytics.js';
import { refundViaRedsys } from './_redsysRefund.js';
import { createNacexReturnShipment } from './_nacexReturnShipment.js';
import { getOrderContact } from '../src/lib/orderContact.js';
import {
  canCustomerRequestReturn,
  computeReturnRefundAmount,
  validateReturnItems,
  ACTIVE_RETURN_STATUSES,
} from '../src/lib/orderReturn.js';
import {
  createReturnToken,
  verifyReturnToken,
} from '../src/lib/returnTokens.js';
import {
  sendAdminReturnRequestEmail,
  sendCustomerReturnDecisionEmail,
  sendCustomerReturnRefundEmail,
  sendCustomerReturnRequestedEmail,
} from '../src/lib/emails/returnEmails.js';
import { insertStockMovements } from '../src/lib/stockMovementLog.js';

function getSupabase(): SupabaseClient | null {
  const supabaseUrl = process.env.VITE_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !serviceKey) return null;
  return createClient(supabaseUrl, serviceKey);
}

function firstQuery(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return String(value[0] || '').trim();
  return String(value || '').trim();
}

function htmlPage(title: string, body: string, ok: boolean): string {
  return `<!DOCTYPE html>
<html lang="es"><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/>
<title>${title} — Modas Me lo Merezco</title>
<style>
body{font-family:system-ui,sans-serif;max-width:480px;margin:48px auto;padding:24px;color:#111}
h1{font-size:1.25rem;margin:0 0 12px}
p{line-height:1.5;color:#444}
.ok{color:#065f46}.ko{color:#991b1b}
a{color:#ff3366}
</style></head>
<body>
  <h1 class="${ok ? 'ok' : 'ko'}">${title}</h1>
  <p>${body}</p>
  <p><a href="/admin?tab=orders">Ir al admin</a></p>
</body></html>`;
}

async function loadOrder(supabase: SupabaseClient, orderId: string): Promise<Order | null> {
  const { data, error } = await supabase
    .from('orders')
    .select('*, customer:customers(name, surname, email, phone)')
    .eq('order_id', orderId)
    .maybeSingle();
  if (error || !data) return null;
  return data as Order;
}

async function loadReturnWithItems(
  supabase: SupabaseClient,
  returnId: string,
): Promise<(ReturnRequest & { items: ReturnRequestItem[] }) | null> {
  const { data, error } = await supabase
    .from('return_requests')
    .select('*')
    .eq('id', returnId)
    .maybeSingle();
  if (error || !data) return null;

  const { data: items } = await supabase
    .from('return_request_items')
    .select('*')
    .eq('return_request_id', returnId);

  return { ...(data as ReturnRequest), items: (items || []) as ReturnRequestItem[] };
}

async function loadActiveReturn(
  supabase: SupabaseClient,
  orderId: string,
): Promise<(ReturnRequest & { items: ReturnRequestItem[] }) | null> {
  const { data, error } = await supabase
    .from('return_requests')
    .select('*')
    .eq('order_id', orderId)
    .in('status', [...ACTIVE_RETURN_STATUSES])
    .order('requested_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error || !data) return null;

  const { data: items } = await supabase
    .from('return_request_items')
    .select('*')
    .eq('return_request_id', data.id);

  return { ...(data as ReturnRequest), items: (items || []) as ReturnRequestItem[] };
}

function assertAccessToken(orderId: string, token: string): boolean {
  return verifyReturnToken(orderId, 'return-access', token);
}

async function resolveAuthedCustomer(
  req: VercelRequest,
  supabase: SupabaseClient,
): Promise<{ userId: string; email: string } | null> {
  const auth = req.headers.authorization;
  if (!auth?.startsWith('Bearer ')) return null;
  const jwt = auth.slice(7).trim();
  if (!jwt) return null;
  const { data, error } = await supabase.auth.getUser(jwt);
  if (error || !data.user) return null;
  return {
    userId: data.user.id,
    email: (data.user.email || '').toLowerCase().trim(),
  };
}

function customerOwnsOrder(
  order: Order,
  customer: { userId: string; email: string },
): boolean {
  if (order.customer_id && order.customer_id === customer.userId) return true;
  const orderEmail = (order.customer_email || order.customer?.email || '').toLowerCase().trim();
  return Boolean(customer.email && orderEmail && customer.email === orderEmail);
}

async function restoreStockForReturn(
  supabase: SupabaseClient,
  order: Order,
  items: ReturnRequestItem[],
): Promise<void> {
  for (const item of items) {
    const variantId = item.variant_id != null ? Number(item.variant_id) : null;
    const qty = Math.abs(Number(item.quantity) || 0);
    if (!qty) continue;

    if (variantId != null && Number.isFinite(variantId)) {
      const { data: variant } = await supabase
        .from('product_variants')
        .select('variant_id, stock, product_id')
        .eq('variant_id', variantId)
        .maybeSingle();

      if (variant) {
        const current = Number(variant.stock) || 0;
        const next = current + qty;
        await supabase
          .from('product_variants')
          .update({ stock: next })
          .eq('variant_id', variantId);

        await insertStockMovements(supabase, [
          {
            variant_id: variantId,
            product_id: item.product_id || variant.product_id,
            product_name: item.name,
            image_url: item.image_url,
            size: item.size,
            color_name: item.color,
            delta: qty,
            resulting_stock: next,
            kind: 'entry',
            note: `Devolución pedido #${order.order_id.split('-')[0].toUpperCase()}`,
          },
        ]);
        continue;
      }
    }

    // Sin variant_id: solo historial informativo
    await insertStockMovements(supabase, [
      {
        variant_id: null,
        product_id: item.product_id,
        product_name: item.name,
        image_url: item.image_url,
        size: item.size,
        color_name: item.color,
        delta: qty,
        resulting_stock: qty,
        kind: 'entry',
        note: `Devolución (sin variante) #${order.order_id.split('-')[0].toUpperCase()}`,
      },
    ]);
  }
}

async function handleGet(
  req: VercelRequest,
  res: VercelResponse,
  supabase: SupabaseClient,
): Promise<void> {
  const action = firstQuery(req.query.action as string | string[] | undefined) || 'get';
  const orderId = firstQuery(req.query.orderId as string | string[] | undefined);
  const token = firstQuery(req.query.token as string | string[] | undefined);
  const returnId = firstQuery(req.query.returnId as string | string[] | undefined);

  // Enlaces firmados del email admin (GET)
  if (action === 'approve' || action === 'reject') {
    if (!orderId || !returnId || !token) {
      res.status(400).setHeader('Content-Type', 'text/html; charset=utf-8');
      res.send(htmlPage('Enlace incompleto', 'Faltan parámetros en el enlace.', false));
      return;
    }
    const expectedAction = action === 'approve' ? 'approve-return' : 'reject-return';
    if (!verifyReturnToken(orderId, expectedAction, token)) {
      res.status(403).setHeader('Content-Type', 'text/html; charset=utf-8');
      res.send(htmlPage('Enlace no válido', 'Este enlace ha caducado o no es correcto.', false));
      return;
    }

    const result =
      action === 'approve'
        ? await decideReturn(supabase, orderId, returnId, true, '')
        : await decideReturn(supabase, orderId, returnId, false, 'Rechazada desde el email');

    if (result.ok === false) {
      res.status(400).setHeader('Content-Type', 'text/html; charset=utf-8');
      res.send(htmlPage('No se pudo completar', result.error, false));
      return;
    }
    res.status(200).setHeader('Content-Type', 'text/html; charset=utf-8');
    res.send(
      htmlPage(
        action === 'approve' ? 'Devolución aprobada' : 'Devolución rechazada',
        action === 'approve'
          ? 'Se ha avisado al cliente para que elija punto Nacex y descargue la etiqueta. Cuando recibas el paquete, márcalo como recibido en el admin y luego reembolsa.'
          : 'Se ha avisado al cliente del rechazo.',
        true,
      ),
    );
    return;
  }

  if (!orderId || !token || !assertAccessToken(orderId, token)) {
    res.status(403).json({ ok: false, message: 'Token no válido o caducado' });
    return;
  }

  const order = await loadOrder(supabase, orderId);
  if (!order) {
    res.status(404).json({ ok: false, message: 'Pedido no encontrado' });
    return;
  }

  const active = await loadActiveReturn(supabase, orderId);
  const accessToken = createReturnToken(orderId, 'return-access');

  res.status(200).json({
    ok: true,
    order: {
      order_id: order.order_id,
      order_status: order.order_status,
      payment_status: order.payment_status,
      order_date: order.order_date,
      shipped_date: order.shipped_date,
      delivery_date: order.delivery_date,
      shipping_street: order.shipping_street,
      shipping_city: order.shipping_city,
      shipping_zip: order.shipping_zip,
      shipping_province: order.shipping_province,
      customer_email: order.customer_email,
      items: order.items || [],
      total_amount: order.total_amount,
    },
    canRequest: canCustomerRequestReturn(order, active),
    returnRequest: active,
    token: accessToken,
  });
}

async function decideReturn(
  supabase: SupabaseClient,
  orderId: string,
  returnId: string,
  approved: boolean,
  adminNotes: string,
): Promise<{ ok: true; returnRequest: ReturnRequest } | { ok: false; error: string }> {
  const existing = await loadReturnWithItems(supabase, returnId);
  if (!existing || existing.order_id !== orderId) {
    return { ok: false, error: 'Solicitud no encontrada' };
  }
  if (existing.status !== 'requested') {
    return { ok: false, error: `La solicitud ya está en estado «${existing.status}»` };
  }

  const now = new Date().toISOString();
  const { data: updated, error } = await supabase
    .from('return_requests')
    .update({
      status: approved ? 'approved' : 'rejected',
      admin_notes: adminNotes || null,
      decided_at: now,
      updated_at: now,
    })
    .eq('id', returnId)
    .eq('status', 'requested')
    .select('*')
    .maybeSingle();

  if (error || !updated) {
    return { ok: false, error: 'No se pudo actualizar la solicitud' };
  }

  const order = await loadOrder(supabase, orderId);
  if (order) {
    try {
      await sendCustomerReturnDecisionEmail(
        order,
        { ...(updated as ReturnRequest), items: existing.items },
        approved,
      );
    } catch (err) {
      console.error('[returns] decision email', err);
    }
  }

  return { ok: true, returnRequest: updated as ReturnRequest };
}

async function handleCreate(
  supabase: SupabaseClient,
  body: Record<string, unknown>,
): Promise<{ ok: true; returnRequest: ReturnRequest } | { ok: false; status: number; message: string }> {
  const orderId = String(body.orderId || '').trim();
  const token = String(body.token || '').trim();
  const reason = String(body.reason || '').trim();
  const customerNotes = String(body.customerNotes || body.customer_notes || '').trim();
  const itemsRaw = body.items;

  if (!orderId || !token || !assertAccessToken(orderId, token)) {
    return { ok: false, status: 403, message: 'Token no válido o caducado' };
  }
  if (!reason) {
    return { ok: false, status: 400, message: 'Indica el motivo de la devolución' };
  }

  const order = await loadOrder(supabase, orderId);
  if (!order) return { ok: false, status: 404, message: 'Pedido no encontrado' };

  const active = await loadActiveReturn(supabase, orderId);
  if (!canCustomerRequestReturn(order, active)) {
    return {
      ok: false,
      status: 400,
      message:
        'No se puede solicitar devolución (pedido no enviado/entregado, fuera de plazo o ya hay una solicitud activa).',
    };
  }

  const validated = validateReturnItems(order, Array.isArray(itemsRaw) ? (itemsRaw as any[]) : []);
  if (validated.ok === false) {
    return { ok: false, status: 400, message: validated.error };
  }

  const refundAmount = computeReturnRefundAmount(validated.items);
  const { data: created, error } = await supabase
    .from('return_requests')
    .insert({
      order_id: orderId,
      status: 'requested',
      reason,
      customer_notes: customerNotes || null,
      refund_amount: refundAmount,
    })
    .select('*')
    .maybeSingle();

  if (error || !created) {
    console.error('[returns] create', error);
    const msg = error?.message?.includes('return_requests_one_active')
      ? 'Ya hay una solicitud de devolución activa para este pedido'
      : 'No se pudo crear la solicitud';
    return { ok: false, status: 400, message: msg };
  }

  const returnId = (created as ReturnRequest).id;
  const rows = validated.items.map((item) => ({
    return_request_id: returnId,
    product_id: item.product_id,
    variant_id: item.variant_id,
    name: item.name,
    size: item.size,
    color: item.color,
    quantity: item.quantity,
    unit_price: item.unit_price,
    image_url: item.image_url,
  }));

  const { error: itemsError } = await supabase.from('return_request_items').insert(rows);
  if (itemsError) {
    console.error('[returns] items', itemsError);
    await supabase.from('return_requests').delete().eq('id', returnId);
    return { ok: false, status: 500, message: 'No se pudieron guardar los artículos' };
  }

  const full = { ...(created as ReturnRequest), items: validated.items };

  try {
    await sendAdminReturnRequestEmail(order, full, validated.items);
    await sendCustomerReturnRequestedEmail(order, full, validated.items);
  } catch (err) {
    console.error('[returns] emails create', err);
  }

  return { ok: true, returnRequest: full };
}

async function handleSetDropoffAndLabel(
  supabase: SupabaseClient,
  body: Record<string, unknown>,
): Promise<{ ok: true; returnRequest: ReturnRequest; tracking: string } | { ok: false; status: number; message: string }> {
  const orderId = String(body.orderId || '').trim();
  const token = String(body.token || '').trim();
  const returnId = String(body.returnId || '').trim();
  const point = body.dropoffPoint as ReturnDropoffPoint | undefined;

  if (!orderId || !token || !assertAccessToken(orderId, token)) {
    return { ok: false, status: 403, message: 'Token no válido o caducado' };
  }
  if (!returnId || !point?.id || !point.name) {
    return { ok: false, status: 400, message: 'Selecciona un punto Nacex' };
  }

  const existing = await loadReturnWithItems(supabase, returnId);
  if (!existing || existing.order_id !== orderId) {
    return { ok: false, status: 404, message: 'Solicitud no encontrada' };
  }
  if (existing.status !== 'approved' && existing.status !== 'label_ready') {
    return {
      ok: false,
      status: 400,
      message: 'La devolución debe estar aprobada para generar la etiqueta',
    };
  }

  if (existing.status === 'label_ready' && existing.nacex_tracking) {
    return {
      ok: true,
      returnRequest: existing,
      tracking: existing.nacex_tracking,
    };
  }

  const order = await loadOrder(supabase, orderId);
  if (!order) return { ok: false, status: 404, message: 'Pedido no encontrado' };

  const contact = getOrderContact(order);
  const shipment = await createNacexReturnShipment({
    orderId,
    customerName: contact.name || 'Cliente',
    customerPhone: contact.phone || '',
    customerEmail: contact.email || order.customer_email,
    originStreet: order.shipping_street || point.address || '',
    originCity: order.shipping_city || point.city || '',
    originZip: order.shipping_zip || point.zip || '',
    shopCode: point.id,
    shopName: point.name,
    shopAddress: point.address,
    shopCity: point.city,
    shopZip: point.zip,
  });

  if (shipment.ok === false) {
    return { ok: false, status: 502, message: shipment.error };
  }

  const now = new Date().toISOString();
  const { data: updated, error } = await supabase
    .from('return_requests')
    .update({
      status: 'label_ready',
      dropoff_point: point,
      nacex_tracking: shipment.tracking,
      nacex_label_key: shipment.tracking,
      updated_at: now,
    })
    .eq('id', returnId)
    .select('*')
    .maybeSingle();

  if (error || !updated) {
    return { ok: false, status: 500, message: 'Etiqueta creada en Nacex pero no se pudo guardar' };
  }

  return {
    ok: true,
    returnRequest: { ...(updated as ReturnRequest), items: existing.items },
    tracking: shipment.tracking,
  };
}

async function handleMarkReceived(
  supabase: SupabaseClient,
  body: Record<string, unknown>,
): Promise<{ ok: true; returnRequest: ReturnRequest } | { ok: false; status: number; message: string }> {
  const returnId = String(body.returnId || '').trim();
  if (!returnId) return { ok: false, status: 400, message: 'Falta returnId' };

  const existing = await loadReturnWithItems(supabase, returnId);
  if (!existing) return { ok: false, status: 404, message: 'Solicitud no encontrada' };

  if (!['label_ready', 'in_transit', 'approved'].includes(existing.status)) {
    return {
      ok: false,
      status: 400,
      message: 'Solo se puede marcar recibido tras aprobar / generar etiqueta',
    };
  }

  const now = new Date().toISOString();
  const { data: updated, error } = await supabase
    .from('return_requests')
    .update({
      status: 'received',
      received_at: now,
      updated_at: now,
      admin_notes: body.adminNotes ? String(body.adminNotes) : existing.admin_notes,
    })
    .eq('id', returnId)
    .select('*')
    .maybeSingle();

  if (error || !updated) {
    return { ok: false, status: 500, message: 'No se pudo marcar como recibido' };
  }

  return {
    ok: true,
    returnRequest: { ...(updated as ReturnRequest), items: existing.items },
  };
}

async function handleRefundReturn(
  supabase: SupabaseClient,
  body: Record<string, unknown>,
): Promise<{ ok: true; returnRequest: ReturnRequest; order: Order } | { ok: false; status: number; message: string }> {
  const returnId = String(body.returnId || '').trim();
  if (!returnId) return { ok: false, status: 400, message: 'Falta returnId' };

  const existing = await loadReturnWithItems(supabase, returnId);
  if (!existing) return { ok: false, status: 404, message: 'Solicitud no encontrada' };
  if (existing.status !== 'received') {
    return {
      ok: false,
      status: 400,
      message: 'Primero marca la devolución como recibida; después podrás reembolsar',
    };
  }

  const order = await loadOrder(supabase, existing.order_id);
  if (!order) return { ok: false, status: 404, message: 'Pedido no encontrado' };

  const amount =
    typeof body.amount === 'number' && body.amount > 0
      ? Math.round(body.amount * 100) / 100
      : computeReturnRefundAmount(existing.items || []);

  if (amount <= 0) {
    return { ok: false, status: 400, message: 'Importe de reembolso inválido' };
  }

  const redsysOrder = String(order.redsys_order || '').trim();
  if (!redsysOrder) {
    return {
      ok: false,
      status: 400,
      message: 'Sin referencia Redsys: haz el reembolso en Canales y marca refunded a mano si hace falta',
    };
  }

  const refund = await refundViaRedsys({ redsysOrder, amountEuros: amount });
  if (refund.ok === false) {
    return { ok: false, status: 502, message: refund.error };
  }

  try {
    await restoreStockForReturn(supabase, order, existing.items || []);
  } catch (err) {
    console.error('[returns] stock restore', err);
  }

  const now = new Date().toISOString();
  const { data: updatedReturn, error: retErr } = await supabase
    .from('return_requests')
    .update({
      status: 'refunded',
      refund_amount: amount,
      refunded_at: now,
      updated_at: now,
    })
    .eq('id', returnId)
    .select('*')
    .maybeSingle();

  if (retErr || !updatedReturn) {
    return {
      ok: false,
      status: 500,
      message: 'Reembolso Redsys OK, pero no se pudo actualizar la solicitud',
    };
  }

  const orderTotal = Number(order.total_amount) || 0;
  const isFullRefund = amount >= orderTotal - 0.02;
  let updatedOrder = order;

  if (isFullRefund) {
    const { data: ord } = await supabase
      .from('orders')
      .update({
        payment_status: 'refunded',
        order_status: 'Cancelled',
      })
      .eq('order_id', order.order_id)
      .select('*, customer:customers(name, surname, email, phone)')
      .maybeSingle();
    if (ord) updatedOrder = ord as Order;
  }

  try {
    await sendCustomerReturnRefundEmail(updatedOrder, amount, existing.items || []);
  } catch (err) {
    console.error('[returns] refund email', err);
  }

  return {
    ok: true,
    returnRequest: { ...(updatedReturn as ReturnRequest), items: existing.items },
    order: updatedOrder,
  };
}

async function handleAdminList(
  supabase: SupabaseClient,
  orderId: string,
): Promise<{ ok: true; returns: ReturnRequest[] } | { ok: false; status: number; message: string }> {
  if (!orderId) return { ok: false, status: 400, message: 'Falta orderId' };

  const { data, error } = await supabase
    .from('return_requests')
    .select('*')
    .eq('order_id', orderId)
    .order('requested_at', { ascending: false });

  if (error) {
    return { ok: false, status: 500, message: error.message };
  }

  const returns: ReturnRequest[] = [];
  for (const row of data || []) {
    const { data: items } = await supabase
      .from('return_request_items')
      .select('*')
      .eq('return_request_id', row.id);
    returns.push({ ...(row as ReturnRequest), items: (items || []) as ReturnRequestItem[] });
  }

  return { ok: true, returns };
}

/** Montado en notify-admin-order (Hobby: máx. 12 functions). */
export async function handleReturns(req: VercelRequest, res: VercelResponse) {
  const supabase = getSupabase();
  if (!supabase) {
    return res.status(500).json({ ok: false, message: 'Base de datos no configurada' });
  }

  if (req.method === 'GET') {
    await handleGet(req, res, supabase);
    return;
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ ok: false, message: 'Método no permitido' });
  }

  const body = (typeof req.body === 'object' && req.body) || {};
  const action = String((body as any).action || '').trim();

  // Acceso desde cuenta cliente (sin token del email)
  if (action === 'mint-access') {
    const orderId = String((body as any).orderId || '').trim();
    if (!orderId) {
      return res.status(400).json({ ok: false, message: 'Falta orderId' });
    }
    const customer = await resolveAuthedCustomer(req, supabase);
    if (!customer) {
      return res.status(401).json({ ok: false, message: 'Inicia sesión para gestionar la devolución' });
    }
    const order = await loadOrder(supabase, orderId);
    if (!order || !customerOwnsOrder(order, customer)) {
      return res.status(403).json({ ok: false, message: 'No tienes acceso a este pedido' });
    }
    const accessToken = createReturnToken(orderId, 'return-access');
    return res.status(200).json({ ok: true, token: accessToken });
  }

  // Acciones de cliente con token
  if (action === 'create') {
    const result = await handleCreate(supabase, body as Record<string, unknown>);
    if (result.ok === false) {
      return res.status(result.status).json({ ok: false, message: result.message });
    }
    return res.status(200).json(result);
  }

  if (action === 'set-dropoff') {
    const result = await handleSetDropoffAndLabel(supabase, body as Record<string, unknown>);
    if (result.ok === false) {
      return res.status(result.status).json({ ok: false, message: result.message });
    }
    return res.status(200).json(result);
  }

  // Acciones admin (sesión)
  const adminActions = new Set(['approve', 'reject', 'mark-received', 'refund', 'list']);
  if (adminActions.has(action)) {
    const auth = await requireAdmin(req);
    if (auth.ok === false) {
      return res.status(auth.status).json({ ok: false, message: auth.message });
    }

    if (action === 'list') {
      const result = await handleAdminList(supabase, String((body as any).orderId || '').trim());
      if (result.ok === false) {
        return res.status(result.status).json({ ok: false, message: result.message });
      }
      return res.status(200).json(result);
    }

    if (action === 'approve' || action === 'reject') {
      const orderId = String((body as any).orderId || '').trim();
      const returnId = String((body as any).returnId || '').trim();
      const notes = String((body as any).adminNotes || '').trim();
      const result = await decideReturn(supabase, orderId, returnId, action === 'approve', notes);
      if (result.ok === false) {
        return res.status(400).json({ ok: false, message: result.error });
      }
      return res.status(200).json(result);
    }

    if (action === 'mark-received') {
      const result = await handleMarkReceived(supabase, body as Record<string, unknown>);
      if (result.ok === false) {
        return res.status(result.status).json({ ok: false, message: result.message });
      }
      return res.status(200).json(result);
    }

    if (action === 'refund') {
      const result = await handleRefundReturn(supabase, body as Record<string, unknown>);
      if (result.ok === false) {
        return res.status(result.status).json({ ok: false, message: result.message });
      }
      return res.status(200).json(result);
    }
  }

  return res.status(400).json({ ok: false, message: `Acción no soportada: ${action || '(vacía)'}` });
}
