-- ============================================================================
-- PREMARASH — Supabase PostgreSQL Schema, RLS Policies & Storage Setup
-- Run this script in your Supabase Project -> SQL Editor.
-- ============================================================================

create extension if not exists pgcrypto;

-- ----------------------------------------------------------------------------
-- 1. Helper Trigger for updated_at
-- ----------------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = timezone('utc', now());
  return new;
end;
$$;

-- ----------------------------------------------------------------------------
-- 2. Admin Profiles (linked to Supabase Auth users)
-- ----------------------------------------------------------------------------
create table if not exists public.admin_profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null unique,
  full_name text not null default 'Premarash Admin',
  role text not null default 'admin' check (role in ('admin', 'editor')),
  is_active boolean not null default true,
  created_at timestamptz not null default timezone('utc', now())
);

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.admin_profiles ap
    where ap.id = auth.uid()
      and ap.is_active = true
      and ap.role in ('admin', 'editor')
  );
$$;

-- ----------------------------------------------------------------------------
-- 3. Categories
-- ----------------------------------------------------------------------------
create table if not exists public.categories (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  slug text not null unique,
  description text,
  sort_order integer not null default 0,
  created_at timestamptz not null default timezone('utc', now())
);

-- ----------------------------------------------------------------------------
-- 4. Occasions
-- ----------------------------------------------------------------------------
create table if not exists public.occasions (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  slug text not null unique,
  subtitle text,
  sort_order integer not null default 0,
  created_at timestamptz not null default timezone('utc', now())
);

-- ----------------------------------------------------------------------------
-- 5. Products
-- ----------------------------------------------------------------------------
create table if not exists public.products (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  slug text not null unique,
  description text not null default '',
  category_id uuid not null references public.categories(id) on delete restrict,
  subcategory text not null default '',
  price numeric(10, 2) check (price is null or price >= 0),
  original_price numeric(10, 2) check (original_price is null or original_price >= 0),
  images text[] not null default '{}',
  featured_image text not null default '',
  occasion_tags text[] not null default '{}',
  recipient_tags text[] not null default '{}',
  stock_status text not null default 'in_stock' check (stock_status in ('in_stock', 'low_stock', 'out_of_stock', 'made_to_order')),
  is_featured boolean not null default false,
  is_bestseller boolean not null default false,
  is_new_arrival boolean not null default false,
  is_active boolean not null default true,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create index if not exists idx_products_category on public.products(category_id);
create index if not exists idx_products_active on public.products(is_active);
create index if not exists idx_products_price on public.products(price);

drop trigger if exists trg_products_updated_at on public.products;
create trigger trg_products_updated_at
  before update on public.products
  for each row execute function public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 6. Enquiries (Custom Gifting, Product Enquiries & Order Requests)
-- ----------------------------------------------------------------------------
create table if not exists public.enquiries (
  id uuid primary key default gen_random_uuid(),
  enquiry_type text not null default 'custom_gift' check (enquiry_type in ('custom_gift', 'product_enquiry', 'order_request')),
  name text not null,
  contact_info text not null,
  occasion text not null default '',
  product_interest text not null default '',
  requested_products jsonb not null default '[]'::jsonb,
  quantity text not null default '',
  budget text not null default '',
  message text not null default '',
  status text not null default 'pending' check (status in ('pending', 'contacted', 'completed')),
  admin_notes text not null default '',
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create index if not exists idx_enquiries_status on public.enquiries(status);
create index if not exists idx_enquiries_created on public.enquiries(created_at desc);

drop trigger if exists trg_enquiries_updated_at on public.enquiries;
create trigger trg_enquiries_updated_at
  before update on public.enquiries
  for each row execute function public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 7. Future E-Commerce Tables (Customers, Orders, Order Items)
-- ----------------------------------------------------------------------------
create table if not exists public.customers (
  id uuid primary key default gen_random_uuid(),
  auth_user_id uuid unique references auth.users(id) on delete set null,
  full_name text not null,
  email text,
  phone text,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

drop trigger if exists trg_customers_updated_at on public.customers;
create trigger trg_customers_updated_at
  before update on public.customers
  for each row execute function public.set_updated_at();

create table if not exists public.orders (
  id uuid primary key default gen_random_uuid(),
  order_number text not null unique,
  customer_id uuid references public.customers(id) on delete set null,
  customer_name text not null,
  customer_contact text not null,
  status text not null default 'order_request' check (status in ('order_request', 'confirmed', 'preparing', 'dispatched', 'completed', 'cancelled')),
  payment_status text not null default 'unpaid' check (payment_status in ('unpaid', 'pending', 'paid', 'refunded')),
  subtotal numeric(10, 2) not null default 0,
  notes text not null default '',
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

drop trigger if exists trg_orders_updated_at on public.orders;
create trigger trg_orders_updated_at
  before update on public.orders
  for each row execute function public.set_updated_at();

create table if not exists public.order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  product_id uuid references public.products(id) on delete set null,
  product_name text not null,
  unit_price numeric(10, 2),
  quantity integer not null default 1 check (quantity > 0),
  line_total numeric(10, 2)
);

-- ----------------------------------------------------------------------------
-- 8. Row Level Security (RLS)
-- ----------------------------------------------------------------------------
alter table public.admin_profiles enable row level security;
alter table public.categories enable row level security;
alter table public.occasions enable row level security;
alter table public.products enable row level security;
alter table public.enquiries enable row level security;
alter table public.customers enable row level security;
alter table public.orders enable row level security;
alter table public.order_items enable row level security;

-- Categories & Occasions: public read, admin write
drop policy if exists "Public can read categories" on public.categories;
create policy "Public can read categories"
  on public.categories for select using (true);

drop policy if exists "Admins can manage categories" on public.categories;
create policy "Admins can manage categories"
  on public.categories for all using (public.is_admin()) with check (public.is_admin());

drop policy if exists "Public can read occasions" on public.occasions;
create policy "Public can read occasions"
  on public.occasions for select using (true);

drop policy if exists "Admins can manage occasions" on public.occasions;
create policy "Admins can manage occasions"
  on public.occasions for all using (public.is_admin()) with check (public.is_admin());

-- Products: public reads active products only; admins full access
drop policy if exists "Public can read active products" on public.products;
create policy "Public can read active products"
  on public.products for select using (is_active = true);

drop policy if exists "Admins can manage products" on public.products;
create policy "Admins can manage products"
  on public.products for all using (public.is_admin()) with check (public.is_admin());

-- Enquiries: public can insert pending enquiries only, never select; admins read/update
drop policy if exists "Public can submit enquiries" on public.enquiries;
create policy "Public can submit enquiries"
  on public.enquiries for insert
  with check (status = 'pending');

drop policy if exists "Admins can manage enquiries" on public.enquiries;
create policy "Admins can manage enquiries"
  on public.enquiries for all using (public.is_admin()) with check (public.is_admin());

-- Admin Profiles & Future Commerce Tables: admin-only until customer auth is enabled
drop policy if exists "Admins read own profile" on public.admin_profiles;
create policy "Admins read own profile"
  on public.admin_profiles for select using (auth.uid() = id or public.is_admin());

drop policy if exists "Admins manage customers" on public.customers;
create policy "Admins manage customers"
  on public.customers for all using (public.is_admin()) with check (public.is_admin());

drop policy if exists "Admins manage orders" on public.orders;
create policy "Admins manage orders"
  on public.orders for all using (public.is_admin()) with check (public.is_admin());

drop policy if exists "Admins manage order_items" on public.order_items;
create policy "Admins manage order_items"
  on public.order_items for all using (public.is_admin()) with check (public.is_admin());

-- ----------------------------------------------------------------------------
-- 9. Supabase Storage Bucket for Product Photography
-- ----------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'product-images',
  'product-images',
  true,
  5242880,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do nothing;

drop policy if exists "Public can view product images" on storage.objects;
create policy "Public can view product images"
  on storage.objects for select
  using (bucket_id = 'product-images');

drop policy if exists "Admins can upload product images" on storage.objects;
create policy "Admins can upload product images"
  on storage.objects for insert
  with check (bucket_id = 'product-images' and public.is_admin());

drop policy if exists "Admins can update product images" on storage.objects;
create policy "Admins can update product images"
  on storage.objects for update
  using (bucket_id = 'product-images' and public.is_admin());

drop policy if exists "Admins can delete product images" on storage.objects;
create policy "Admins can delete product images"
  on storage.objects for delete
  using (bucket_id = 'product-images' and public.is_admin());

