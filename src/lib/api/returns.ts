import { supabase } from '../supabase';
import type { Order, ReturnDropoffPoint, ReturnRequest } from '@/types';

async function getAccessToken(): Promise<string> {
  const { data: sessionData } = await supabase.auth.getSession();
  let accessToken = sessionData.session?.access_token || '';
  if (!accessToken) {
    const { data: refreshed } = await supabase.auth.refreshSession();
    accessToken = refreshed.session?.access_token || '';
  }
  return accessToken;
}

export type ReturnOrderSnapshot = Pick<
  Order,
  | 'order_id'
  | 'order_status'
  | 'payment_status'
  | 'order_date'
  | 'shipped_date'
  | 'delivery_date'
  | 'shipping_street'
  | 'shipping_city'
  | 'shipping_zip'
  | 'shipping_province'
  | 'customer_email'
  | 'items'
  | 'total_amount'
>;

export const returnsApi = {
  mintAccess: async (orderId: string): Promise<string> => {
    const accessToken = await getAccessToken();
    if (!accessToken) {
      throw new Error('Inicia sesión para gestionar la devolución');
    }
    const response = await fetch('/api/returns', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({ action: 'mint-access', orderId }),
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error((body as { message?: string }).message || 'No se pudo abrir la devolución');
    }
    return (body as { token: string }).token;
  },

  get: async (
    orderId: string,
    token: string,
  ): Promise<{
    order: ReturnOrderSnapshot;
    canRequest: boolean;
    returnRequest: ReturnRequest | null;
    token: string;
  }> => {
    const params = new URLSearchParams({ orderId, token });
    const response = await fetch(`/api/returns?${params.toString()}`);
    const body = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error((body as { message?: string }).message || 'No se pudo cargar la devolución');
    }
    return body as {
      order: ReturnOrderSnapshot;
      canRequest: boolean;
      returnRequest: ReturnRequest | null;
      token: string;
    };
  },

  create: async (payload: {
    orderId: string;
    token: string;
    reason: string;
    customerNotes?: string;
    items: Array<{
      product_id?: string;
      variant_id?: number | null;
      size?: string;
      color?: string;
      quantity: number;
    }>;
  }): Promise<ReturnRequest> => {
    const response = await fetch('/api/returns', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'create', ...payload }),
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error((body as { message?: string }).message || 'No se pudo enviar la solicitud');
    }
    return (body as { returnRequest: ReturnRequest }).returnRequest;
  },

  setDropoff: async (payload: {
    orderId: string;
    token: string;
    returnId: string;
    dropoffPoint: ReturnDropoffPoint;
  }): Promise<{ returnRequest: ReturnRequest; tracking: string }> => {
    const response = await fetch('/api/returns', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'set-dropoff', ...payload }),
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error((body as { message?: string }).message || 'No se pudo generar la etiqueta');
    }
    return body as { returnRequest: ReturnRequest; tracking: string };
  },

  listForOrder: async (orderId: string): Promise<ReturnRequest[]> => {
    const accessToken = await getAccessToken();
    if (!accessToken) throw new Error('Sesión de admin no disponible');

    const response = await fetch('/api/returns', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({ action: 'list', orderId }),
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error((body as { message?: string }).message || 'No se pudieron cargar las devoluciones');
    }
    return (body as { returns: ReturnRequest[] }).returns || [];
  },

  approve: async (orderId: string, returnId: string, adminNotes?: string): Promise<ReturnRequest> => {
    const accessToken = await getAccessToken();
    if (!accessToken) throw new Error('Sesión de admin no disponible');

    const response = await fetch('/api/returns', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({ action: 'approve', orderId, returnId, adminNotes }),
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error((body as { message?: string }).message || 'No se pudo aprobar');
    }
    return (body as { returnRequest: ReturnRequest }).returnRequest;
  },

  reject: async (orderId: string, returnId: string, adminNotes?: string): Promise<ReturnRequest> => {
    const accessToken = await getAccessToken();
    if (!accessToken) throw new Error('Sesión de admin no disponible');

    const response = await fetch('/api/returns', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({ action: 'reject', orderId, returnId, adminNotes }),
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error((body as { message?: string }).message || 'No se pudo rechazar');
    }
    return (body as { returnRequest: ReturnRequest }).returnRequest;
  },

  markReceived: async (returnId: string, adminNotes?: string): Promise<ReturnRequest> => {
    const accessToken = await getAccessToken();
    if (!accessToken) throw new Error('Sesión de admin no disponible');

    const response = await fetch('/api/returns', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({ action: 'mark-received', returnId, adminNotes }),
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error((body as { message?: string }).message || 'No se pudo marcar como recibido');
    }
    return (body as { returnRequest: ReturnRequest }).returnRequest;
  },

  refund: async (returnId: string, amount?: number): Promise<{ returnRequest: ReturnRequest; order: Order }> => {
    const accessToken = await getAccessToken();
    if (!accessToken) throw new Error('Sesión de admin no disponible');

    const response = await fetch('/api/returns', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({
        action: 'refund',
        returnId,
        ...(typeof amount === 'number' ? { amount } : {}),
      }),
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error((body as { message?: string }).message || 'No se pudo reembolsar');
    }
    return body as { returnRequest: ReturnRequest; order: Order };
  },
};
