-- Solicitud de cancelación/devolución del cliente antes del envío.
alter table orders add column if not exists cancel_requested_at timestamptz;
