-- Solicitudes de devolución post-venta (parciales, con aprobación admin).
-- Aplicar en la base Postgres del proyecto.

create table if not exists public.return_requests (
  id uuid primary key default gen_random_uuid(),
  order_id text not null references public.orders(order_id) on delete cascade,
  status text not null default 'requested'
    check (status in (
      'requested',
      'approved',
      'rejected',
      'label_ready',
      'in_transit',
      'received',
      'refunded',
      'cancelled'
    )),
  reason text not null default '',
  customer_notes text,
  admin_notes text,
  nacex_tracking text,
  nacex_label_key text,
  dropoff_point jsonb,
  refund_amount numeric(12, 2),
  requested_at timestamptz not null default now(),
  decided_at timestamptz,
  received_at timestamptz,
  refunded_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists return_requests_order_id_idx
  on public.return_requests (order_id);

create index if not exists return_requests_status_idx
  on public.return_requests (status);

create table if not exists public.return_request_items (
  id bigserial primary key,
  return_request_id uuid not null references public.return_requests(id) on delete cascade,
  product_id text,
  variant_id integer,
  name text not null default '',
  size text,
  color text,
  quantity integer not null check (quantity > 0),
  unit_price numeric(12, 2) not null default 0,
  image_url text
);

create index if not exists return_request_items_return_id_idx
  on public.return_request_items (return_request_id);

-- Solo una solicitud "activa" por pedido a la vez.
create unique index if not exists return_requests_one_active_per_order
  on public.return_requests (order_id)
  where status in ('requested', 'approved', 'label_ready', 'in_transit', 'received');
