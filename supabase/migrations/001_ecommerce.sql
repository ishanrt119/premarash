-- ============================================================================
-- PREMARASH — Migration 001: Complete E-Commerce, Customer Auth, Addresses,
-- Payments (UPI), Atomic Stock/Order RPC & Admin Audit Logging
-- Run this in Supabase SQL Editor AFTER supabase/schema.sql.
-- Safe and idempotent (extends existing tables without dropping data).
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Products: Add numeric stock_quantity (null = made-to-order / unlimited)
-- ----------------------------------------------------------------------------
alter table public.products
  add column if not exists stock_quantity integer check (stock_quantity is null or stock_quantity >= 0);

-- ----------------------------------------------------------------------------
-- 2. Customers: Customer profile RLS (read/insert/update own profile only)
-- ----------------------------------------------------------------------------
alter table public.customers
  add column if not exists default_address_id uuid;

create index if not exists idx_customers_auth_user on public.customers(auth_user_id);

drop policy if exists "Customers can read own profile" on public.customers;
create policy "Customers can read own profile"
  on public.customers for select
  using (auth.uid() = auth_user_id);

drop policy if exists "Customers can insert own profile" on public.customers;
create policy "Customers can insert own profile"
  on public.customers for insert
  with check (auth.uid() = auth_user_id);

drop policy if exists "Customers can update own profile" on public.customers;
create policy "Customers can update own profile"
  on public.customers for update
  using (auth.uid() = auth_user_id)
  with check (auth.uid() = auth_user_id);

-- ----------------------------------------------------------------------------
-- 3. Customer Addresses
-- ----------------------------------------------------------------------------
create table if not exists public.customer_addresses (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.customers(id) on delete cascade,
  auth_user_id uuid not null references auth.users(id) on delete cascade,
  full_name text not null,
  phone text not null,
  house_flat text not null,
  street_area text not null,
  landmark text not null default '',
  city text not null,
  state text not null,
  pin_code text not null check (pin_code ~ '^[1-9][0-9]{5}$'),
  delivery_instructions text not null default '',
  is_default boolean not null default false,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create index if not exists idx_customer_addresses_user on public.customer_addresses(auth_user_id);
create unique index if not exists idx_customer_addresses_one_default
  on public.customer_addresses(auth_user_id) where (is_default = true);

drop trigger if exists trg_customer_addresses_updated_at on public.customer_addresses;
create trigger trg_customer_addresses_updated_at
  before update on public.customer_addresses
  for each row execute function public.set_updated_at();

alter table public.customer_addresses enable row level security;

drop policy if exists "Customers manage own addresses" on public.customer_addresses;
create policy "Customers manage own addresses"
  on public.customer_addresses for all
  using (auth.uid() = auth_user_id)
  with check (auth.uid() = auth_user_id);

drop policy if exists "Admins read addresses" on public.customer_addresses;
create policy "Admins read addresses"
  on public.customer_addresses for select
  using (public.is_admin());

-- ----------------------------------------------------------------------------
-- 4. Orders & Order Items Extensions
-- ----------------------------------------------------------------------------
alter table public.orders
  add column if not exists auth_user_id uuid references auth.users(id) on delete set null,
  add column if not exists customer_snapshot jsonb not null default '{}'::jsonb,
  add column if not exists shipping_address jsonb not null default '{}'::jsonb,
  add column if not exists shipping_amount numeric(10, 2) not null default 0 check (shipping_amount >= 0),
  add column if not exists discount_amount numeric(10, 2) not null default 0 check (discount_amount >= 0),
  add column if not exists final_amount numeric(10, 2) not null default 0 check (final_amount >= 0),
  add column if not exists payment_method text not null default 'upi_qr',
  add column if not exists utr_reference text not null default '',
  add column if not exists idempotency_key text;

create unique index if not exists idx_orders_idempotency_key
  on public.orders(idempotency_key) where (idempotency_key is not null);

create index if not exists idx_orders_auth_user on public.orders(auth_user_id, created_at desc);
create index if not exists idx_orders_status on public.orders(status);
create index if not exists idx_orders_payment_status on public.orders(payment_status);

-- Replace legacy status checks to support full e-commerce lifecycle + legacy rows
alter table public.orders drop constraint if exists orders_status_check;
alter table public.orders add constraint orders_status_check
  check (status in (
    'order_request', 'placed', 'confirmed', 'processing',
    'packed', 'shipped', 'out_for_delivery', 'delivered', 'cancelled',
    'preparing', 'dispatched', 'completed'
  ));

alter table public.orders drop constraint if exists orders_payment_status_check;
alter table public.orders add constraint orders_payment_status_check
  check (payment_status in ('unpaid', 'pending', 'pending_verification', 'paid', 'failed', 'refunded'));

alter table public.order_items
  add column if not exists product_image text not null default '',
  add column if not exists variant text not null default '';

-- Customer SELECT-only RLS on orders & order_items (customers NEVER mutate totals/statuses)
drop policy if exists "Customers read own orders" on public.orders;
create policy "Customers read own orders"
  on public.orders for select
  using (auth.uid() = auth_user_id);

drop policy if exists "Customers read own order items" on public.order_items;
create policy "Customers read own order items"
  on public.order_items for select
  using (
    exists (
      select 1 from public.orders o
      where o.id = order_items.order_id
        and o.auth_user_id = auth.uid()
    )
  );

-- ----------------------------------------------------------------------------
-- 5. Payments Table
-- ----------------------------------------------------------------------------
create table if not exists public.payments (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  customer_id uuid references public.customers(id) on delete set null,
  auth_user_id uuid references auth.users(id) on delete set null,
  payment_method text not null default 'upi_qr',
  amount numeric(10, 2) not null check (amount >= 0),
  currency text not null default 'INR',
  status text not null default 'pending' check (status in ('pending', 'pending_verification', 'paid', 'failed', 'refunded')),
  upi_uri text not null default '',
  utr_reference text not null default '',
  submitted_at timestamptz,
  verified_by uuid references auth.users(id) on delete set null,
  verified_at timestamptz,
  verification_notes text not null default '',
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create index if not exists idx_payments_order on public.payments(order_id);
create index if not exists idx_payments_status on public.payments(status);
create unique index if not exists idx_payments_unique_utr
  on public.payments(upper(utr_reference)) where (utr_reference <> '' and status <> 'failed');

drop trigger if exists trg_payments_updated_at on public.payments;
create trigger trg_payments_updated_at
  before update on public.payments
  for each row execute function public.set_updated_at();

alter table public.payments enable row level security;

drop policy if exists "Customers read own payments" on public.payments;
create policy "Customers read own payments"
  on public.payments for select
  using (auth.uid() = auth_user_id);

drop policy if exists "Admins manage payments" on public.payments;
create policy "Admins manage payments"
  on public.payments for all
  using (public.is_admin())
  with check (public.is_admin());

-- ----------------------------------------------------------------------------
-- 6. Order Audit Logs (tracks payment verifications & status changes)
-- ----------------------------------------------------------------------------
create table if not exists public.order_audit_logs (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  actor_id uuid references auth.users(id) on delete set null,
  actor_role text not null default 'system',
  actor_email text not null default '',
  action text not null,
  previous_value jsonb not null default '{}'::jsonb,
  new_value jsonb not null default '{}'::jsonb,
  notes text not null default '',
  created_at timestamptz not null default timezone('utc', now())
);

create index if not exists idx_order_audit_order on public.order_audit_logs(order_id, created_at desc);

alter table public.order_audit_logs enable row level security;

drop policy if exists "Admins read and insert order audit logs" on public.order_audit_logs;
create policy "Admins read and insert order audit logs"
  on public.order_audit_logs for all
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists "Customers read own order timeline" on public.order_audit_logs;
create policy "Customers read own order timeline"
  on public.order_audit_logs for select
  using (
    exists (
      select 1 from public.orders o
      where o.id = order_audit_logs.order_id
        and o.auth_user_id = auth.uid()
    )
  );

-- ----------------------------------------------------------------------------
-- 7. Atomic Order Creation RPC (locks stock, validates prices, prevents dupes)
-- ----------------------------------------------------------------------------
create or replace function public.create_ecommerce_order(
  p_auth_user_id uuid,
  p_customer_id uuid,
  p_customer_snapshot jsonb,
  p_shipping_address jsonb,
  p_items jsonb,
  p_shipping_amount numeric,
  p_discount_amount numeric,
  p_payment_method text,
  p_notes text,
  p_idempotency_key text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_existing public.orders%rowtype;
  v_item jsonb;
  v_prod public.products%rowtype;
  v_qty integer;
  v_subtotal numeric(10, 2) := 0;
  v_final numeric(10, 2) := 0;
  v_order_id uuid;
  v_order_number text;
  v_shipping numeric(10, 2) := greatest(0, coalesce(p_shipping_amount, 0));
  v_discount numeric(10, 2) := greatest(0, coalesce(p_discount_amount, 0));
begin
  if p_auth_user_id is null then
    raise exception 'Authentication required to place an order.';
  end if;

  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Shopping cart is empty.';
  end if;

  -- Idempotency guard against duplicate submissions
  if p_idempotency_key is not null and length(trim(p_idempotency_key)) > 0 then
    select * into v_existing from public.orders where idempotency_key = p_idempotency_key limit 1;
    if found then
      return jsonb_build_object(
        'order_id', v_existing.id,
        'order_number', v_existing.order_number,
        'subtotal', v_existing.subtotal,
        'shipping_amount', v_existing.shipping_amount,
        'discount_amount', v_existing.discount_amount,
        'final_amount', v_existing.final_amount,
        'payment_status', v_existing.payment_status,
        'status', v_existing.status,
        'deduplicated', true
      );
    end if;
  end if;

  -- Lock & validate every product row in deterministic order
  for v_item in select * from jsonb_array_elements(p_items) loop
    v_qty := coalesce((v_item->>'quantity')::integer, 0);
    if v_qty <= 0 or v_qty > 99 then
      raise exception 'Invalid item quantity (%).', v_qty;
    end if;

    select * into v_prod
    from public.products
    where id = (v_item->>'product_id')::uuid
    for update;

    if not found or not v_prod.is_active then
      raise exception 'One or more products are no longer available.';
    end if;

    if v_prod.stock_status = 'out_of_stock' then
      raise exception 'Product "%" is currently out of stock.', v_prod.name;
    end if;

    if v_prod.price is null or v_prod.price <= 0 then
      raise exception 'Product "%" requires a custom enquiry and cannot be ordered directly online.', v_prod.name;
    end if;

    if v_prod.stock_quantity is not null then
      if v_prod.stock_quantity < v_qty then
        raise exception 'Only % unit(s) available for "%".', v_prod.stock_quantity, v_prod.name;
      end if;

      update public.products
      set stock_quantity = stock_quantity - v_qty,
          stock_status = case
            when (stock_quantity - v_qty) <= 0 then 'out_of_stock'
            when (stock_quantity - v_qty) <= 3 then 'low_stock'
            else stock_status
          end
      where id = v_prod.id;
    end if;

    v_subtotal := v_subtotal + (v_prod.price * v_qty);
  end loop;

  v_discount := least(v_discount, v_subtotal);
  v_final := greatest(0, v_subtotal + v_shipping - v_discount);
  v_order_number := 'PRM-' || to_char(timezone('Asia/Kolkata', now()), 'YYMMDD') || '-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 5));

  insert into public.orders (
    order_number, customer_id, auth_user_id,
    customer_name, customer_contact,
    customer_snapshot, shipping_address,
    status, payment_status, payment_method,
    subtotal, shipping_amount, discount_amount, final_amount,
    notes, idempotency_key
  )
  values (
    v_order_number,
    p_customer_id,
    p_auth_user_id,
    coalesce(p_customer_snapshot->>'full_name', ''),
    coalesce(p_customer_snapshot->>'phone', p_customer_snapshot->>'email', ''),
    coalesce(p_customer_snapshot, '{}'::jsonb),
    coalesce(p_shipping_address, '{}'::jsonb),
    'placed',
    'pending',
    coalesce(p_payment_method, 'upi_qr'),
    v_subtotal,
    v_shipping,
    v_discount,
    v_final,
    coalesce(p_notes, ''),
    nullif(trim(coalesce(p_idempotency_key, '')), '')
  )
  returning id into v_order_id;

  -- Insert order_items snapshots
  for v_item in select * from jsonb_array_elements(p_items) loop
    v_qty := (v_item->>'quantity')::integer;
    select * into v_prod from public.products where id = (v_item->>'product_id')::uuid;

    insert into public.order_items (
      order_id, product_id, product_name, product_image, variant, unit_price, quantity, line_total
    )
    values (
      v_order_id,
      v_prod.id,
      v_prod.name,
      coalesce(nullif(v_prod.featured_image, ''), v_prod.images[1], ''),
      coalesce(v_item->>'variant', ''),
      v_prod.price,
      v_qty,
      v_prod.price * v_qty
    );
  end loop;

  insert into public.payments (
    order_id, customer_id, auth_user_id, payment_method, amount, currency, status
  )
  values (
    v_order_id, p_customer_id, p_auth_user_id, coalesce(p_payment_method, 'upi_qr'), v_final, 'INR', 'pending'
  );

  insert into public.order_audit_logs (
    order_id, actor_id, actor_role, actor_email, action, new_value, notes
  )
  values (
    v_order_id,
    p_auth_user_id,
    'customer',
    coalesce(p_customer_snapshot->>'email', ''),
    'order_placed',
    jsonb_build_object('status', 'placed', 'payment_status', 'pending', 'final_amount', v_final),
    'Order placed via checkout.'
  );

  return jsonb_build_object(
    'order_id', v_order_id,
    'order_number', v_order_number,
    'subtotal', v_subtotal,
    'shipping_amount', v_shipping,
    'discount_amount', v_discount,
    'final_amount', v_final,
    'payment_status', 'pending',
    'status', 'placed',
    'deduplicated', false
  );
end;
$$;
