-- Referencia Redsys necesaria para devoluciones REST (mismo Ds_Order del cobro).
alter table orders add column if not exists redsys_order text;
alter table orders add column if not exists redsys_auth_code text;
