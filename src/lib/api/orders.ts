
import { supabase } from '../supabase';
import type { Order } from '@/types';

/** Filtro del listado de pedidos en admin: todos (por defecto), ventas o pago pendiente. */
export type AdminOrderListFilter = 'all' | 'fulfilled' | 'awaiting_payment';

export const orders = {
  getAll: async (
    page = 1,
    pageSize = 20,
    listFilter: AdminOrderListFilter = 'all'
  ): Promise<{ orders: Order[], total: number }> => {
    const from = (page - 1) * pageSize;
    const to = from + pageSize - 1;

    let query = supabase
      .from('orders')
      .select('*, customer:customers(name, surname, email, phone)', { count: 'exact' });

    if (listFilter === 'awaiting_payment') {
      query = query.eq('order_status', 'Pending');
    } else if (listFilter === 'fulfilled') {
      query = query.in('order_status', ['Paid', 'Shipped', 'Delivered']);
    }

    const { data, error, count } = await query
      .order('order_date', { ascending: false })
      .range(from, to);

    if (error) throw error;
    return {
      orders: data || [],
      total: count || 0
    };
  },

  getByCustomer: async (
    idOrEmail: string,
    page = 1,
    pageSize = 20,
    email?: string
  ): Promise<Order[]> => {
    const from = (page - 1) * pageSize;
    const to = from + pageSize - 1;
    const cleanEmail = (email || (idOrEmail.includes('@') ? idOrEmail : '')).toLowerCase().trim();
    const customerId = idOrEmail.includes('@') ? '' : idOrEmail;

    let query = supabase
      .from('orders')
      .select('*, customer:customers(name, surname, email, phone)');

    if (customerId && cleanEmail) {
      query = query.or(
        `customer_id.eq.${customerId},customer_email.ilike."${cleanEmail}"`
      );
    } else if (cleanEmail) {
      query = query.ilike('customer_email', cleanEmail);
    } else if (customerId) {
      query = query.eq('customer_id', customerId);
    } else {
      return [];
    }

    const { data, error } = await query
      .order('order_date', { ascending: false })
      .range(from, to);

    if (error) throw error;
    return data || [];
  },

  /**
   * Vincula pedidos hechos como invitado (mismo email, sin customer_id)
   * al perfil del cliente tras registro o login.
   */
  claimGuestOrdersByEmail: async (email: string, customerId: string): Promise<Order[]> => {
    const cleanEmail = email.toLowerCase().trim();
    if (!cleanEmail || !customerId) return [];

    const { data: guestOrders, error: findError } = await supabase
      .from('orders')
      .select('*')
      .is('customer_id', null)
      .ilike('customer_email', cleanEmail)
      .order('order_date', { ascending: false });

    if (findError) throw findError;
    if (!guestOrders?.length) return [];

    const ids = guestOrders.map((o) => o.order_id);
    const { data, error } = await supabase
      .from('orders')
      .update({ customer_id: customerId })
      .in('order_id', ids)
      .select('*');

    if (error) throw error;
    return data?.length ? data : guestOrders.map((o) => ({ ...o, customer_id: customerId }));
  },

  getById: async (order_id: string): Promise<Order | null> => {
    const { data, error } = await supabase
      .from('orders')
      .select('*, customer:customers(name, surname, email, phone)')
      .eq('order_id', order_id)
      .maybeSingle();

    if (error) throw error;
    return data;
  },

  create: async (order: Omit<Order, 'order_id'>): Promise<Order> => {
    const { data, error } = await supabase
      .from('orders')
      .insert([order])
      .select()
      .maybeSingle();

    if (error) throw error;
    return data;
  },

  update: async (order_id: string, updates: Partial<Order>): Promise<Order> => {
    const { data, error } = await supabase
      .from('orders')
      .update(updates)
      .eq('order_id', order_id)
      .select()
      .maybeSingle();

    if (error) throw error;
    return data;
  },

  delete: async (order_id: string): Promise<void> => {
    const { data, error } = await supabase
      .from('orders')
      .delete()
      .eq('order_id', order_id)
      .select('order_id');

    if (error) throw error;
    if (!data || data.length === 0) {
      throw new Error('No se pudo eliminar el pedido. Comprueba tus permisos de administrador.');
    }
  },

  deleteMany: async (order_ids: string[]): Promise<number> => {
    const uniqueIds = [...new Set(order_ids.map((id) => id.trim()).filter(Boolean))];
    if (uniqueIds.length === 0) return 0;

    const { data, error } = await supabase
      .from('orders')
      .delete()
      .in('order_id', uniqueIds)
      .select('order_id');

    if (error) throw error;
    if (!data || data.length === 0) {
      throw new Error('No se pudieron eliminar los pedidos. Comprueba tus permisos de administrador.');
    }
    return data.length;
  },

  /** Cliente autenticado: solicita cancelación antes del envío (avisa al admin). */
  requestCancel: async (order_id: string): Promise<{ already?: boolean }> => {
    const { data: sessionData } = await supabase.auth.getSession();
    let accessToken = sessionData.session?.access_token || '';
    if (!accessToken) {
      const { data: refreshed } = await supabase.auth.refreshSession();
      accessToken = refreshed.session?.access_token || '';
    }
    if (!accessToken) {
      throw new Error('Sesión no disponible. Inicia sesión para cancelar el pedido.');
    }

    const response = await fetch('/api/notify-admin-order', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({ action: 'request-cancel', orderId: order_id }),
    });

    const body = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(
        (body as { message?: string }).message || 'No se pudo solicitar la cancelación',
      );
    }
    return { already: Boolean((body as { already?: boolean }).already) };
  },

  /** Devolución total vía Redsys REST (requiere sesión admin). */
  refund: async (order_id: string, amount?: number): Promise<Order> => {
    const { data: sessionData } = await supabase.auth.getSession();
    let accessToken = sessionData.session?.access_token || '';
    if (!accessToken) {
      const { data: refreshed } = await supabase.auth.refreshSession();
      accessToken = refreshed.session?.access_token || '';
    }
    if (!accessToken) {
      throw new Error('Sesión de admin no disponible');
    }

    const response = await fetch('/api/notify-admin-order', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({
        action: 'refund',
        orderId: order_id,
        ...(typeof amount === 'number' ? { amount } : {}),
      }),
    });

    const body = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(
        (body as { message?: string }).message || 'No se pudo realizar la devolución',
      );
    }

    return (body as { order: Order }).order;
  },
};
