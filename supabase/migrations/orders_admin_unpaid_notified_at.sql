-- Flag to send unpaid/abandoned payment admin emails only once per order.
alter table orders add column if not exists admin_unpaid_notified_at timestamptz;
