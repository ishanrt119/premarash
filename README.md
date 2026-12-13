# PREMARASH — The Touch of Love

Full-stack e-commerce storefront and admin portal for **PREMARASH**, a heritage-inspired Indian lifestyle and gifting brand offering **Jewellery**, **Gift Hampers**, and **Candles**.

## Project Structure

```text
premarash/
├── index.html                        # Storefront, Customer Auth/Account, Cart & UPI Checkout
├── admin.html                        # Admin Portal (/admin): Products, Enquiries & Orders/UPI Verification
├── logo.PNG                          # Brand logo
├── IMG_0712.PNG – IMG_0716.PNG       # Product photography (Gift Hampers)
├── package.json                      # Dependencies (@supabase/server, @supabase/supabase-js, qrcode)
├── .env.example                      # Environment variable template (placeholders only)
├── netlify.toml                      # Redirects (/admin, /api/*) & security headers
├── supabase/
│   ├── schema.sql                    # Base PostgreSQL schema, triggers, RLS, Storage bucket
│   ├── migrations/
│   │   └── 001_ecommerce.sql         # E-commerce migration: stock, customer addresses, UPI payments, atomic order RPC, RLS
│   └── seed.sql                      # Optional starter categories, occasions & sample products
├── netlify/
│   └── functions/
│       ├── _lib/supabase.mjs         # @supabase/server JWT/JWKS verification, RLS clients, pricing & UPI QR generator
│       ├── get-products.mjs          # Public active catalogue endpoint (publishable RLS client)
│       ├── submit-enquiry.mjs        # Public enquiry & custom gifting request submission
│       ├── customer-auth.mjs         # Customer signup, login, refresh, forgot/reset/change password
│       ├── customer-account.mjs      # Authenticated customer profile & saved delivery addresses (RLS)
│       ├── create-order.mjs          # Atomic server-priced checkout + stock decrement + dynamic UPI QR
│       ├── customer-orders.mjs       # Authenticated order history/details + UTR claim submission (RLS)
│       ├── admin-auth.mjs            # Admin login & JWT/JWKS session verification
│       ├── manage-products.mjs       # Protected product & stock CRUD (user-scoped RLS client)
│       ├── manage-enquiries.mjs      # Protected enquiry review & status updates (user-scoped RLS)
│       ├── manage-orders.mjs         # Protected order fulfilment & manual UPI payment verification + audit log
│       └── upload-image.mjs          # Protected image upload to Supabase Storage (user-scoped RLS)
└── test/
    ├── functions.test.mjs            # Core catalog, admin auth & enquiry tests
    └── ecommerce.test.mjs            # Full customer auth, cart/checkout, UPI QR, UTR & admin verification tests
```

## 1. Supabase Setup

1. Create a project on [Supabase](https://supabase.com).
2. Open **SQL Editor** and run `supabase/schema.sql` (skip if already applied).
3. Run the e-commerce migration `supabase/migrations/001_ecommerce.sql` in **SQL Editor**:
   - Adds `stock_quantity` to `products`.
   - Adds `default_address_id` to `customers` and strict owner-only RLS policies.
   - Creates `customer_addresses`, `payments`, `order_audit_logs`, and extends `orders` / `order_items`.
   - Creates the atomic `public.create_ecommerce_order(...)` RPC (`FOR UPDATE` stock lock, server-side subtotal/shipping/discount calculation, idempotency protection).
4. *(Optional Demo Inventory)* Run `supabase/seed.sql` to populate starter categories, occasions, stock quantities, and sample products (including the `IMG_0712.PNG`–`IMG_0716.PNG` hamper photography). Delete or edit them from `/admin` once real inventory is finalised.
5. **Authentication configuration (Supabase Dashboard -> Authentication)**:
   - Under **URL Configuration**, add your Netlify site URL (e.g. `https://your-site.netlify.app`) to **Site URL** and **Redirect URLs** so password-reset links return smoothly to your storefront.
   - Customer registration in `customer-auth.mjs` automatically confirms email via the server-side Admin API (`email_confirm: true`) and logs the customer in immediately; for complete consistency, you may also turn off **Confirm email** under **Authentication → Providers → Email** in Supabase.
6. **Create your first Admin user**:
   - In Supabase **Authentication → Users**, click **Add user** (email + password) and copy the new user's UUID.
   - In **SQL Editor**, run:
     ```sql
     insert into public.admin_profiles (id, email, full_name, role, is_active)
     values ('PASTE-USER-UUID-HERE', 'admin@yourdomain.com', 'Premarash Admin', 'admin', true);
     ```

## 2. Netlify Environment Variables & Deployment

1. Push updates to your existing GitHub repository connected to Netlify (do not create a duplicate site).
2. Add the following **Environment Variables** in **Netlify → Site configuration → Environment variables** (see `.env.example`):
   - `SUPABASE_URL` — Project URL (`https://<project-ref>.supabase.co`)
   - `SUPABASE_PUBLISHABLE_KEY` — Publishable key (`sb_publishable_...`, respects RLS)
   - `SUPABASE_SECRET_KEY` — Secret key (`sb_secret_...`, server-side only; never expose to frontend)
   - `SUPABASE_JWKS_URL` — JWKS endpoint (`https://<project-ref>.supabase.co/auth/v1/.well-known/jwks.json`)
   - `PREMARASH_UPI_ID` — Merchant UPI VPA used to generate dynamic checkout QR codes (e.g. `premarash@icici`)
   - `PREMARASH_UPI_NAME` — Merchant display name encoded into the UPI URI (e.g. `PREMARASH`)
3. Trigger a deploy. Netlify installs `package.json` dependencies (`@supabase/server`, `@supabase/supabase-js`, `qrcode`) for the functions bundler. Storefront runs at `/` and Admin Portal at `/admin`.

## 3. Storefront Configuration & Pricing Rules

- Open `index.html` and update `SITE_CONFIG` near the top of `<script>` (`whatsappNumber`, `instagram.url`, `contact`).
- Server shipping & pricing constants live in `netlify/functions/_lib/supabase.mjs` (`FREE_SHIPPING_THRESHOLD = 999`, `STANDARD_SHIPPING_FEE = 79`) and mirror the calculation inside `public.create_ecommerce_order(...)` in `supabase/migrations/001_ecommerce.sql`. Update both together if shipping thresholds change.

## 4. UPI Payment Verification & Security

- **Zero frontend secrets**: Neither `index.html` nor `admin.html` embeds Supabase keys or raw merchant UPI credentials.
- **Dynamic Server-Priced UPI QR**: When `PREMARASH_UPI_ID` is configured, checkout generates a `upi://pay` URI and PNG QR encoding the exact server-calculated `final_amount` and unique order number. If `PREMARASH_UPI_ID` is unset, checkout displays an honest "UPI Payment Setup Incomplete" notice instead of generating a fake QR.
- **No Fake Auto-Verification**: Submitting a customer UTR transitions `payment_status` to `pending_verification` only — never `paid`. An authenticated admin must inspect the bank statement / UPI app and explicitly click **Verify & Mark Paid** in `/admin` (logged in `order_audit_logs`) before the payment status becomes `paid`.
- **Automatic Payment Gateways**: When you are ready for instant automated UPI/card verification via Razorpay or Cashfree webhooks, add gateway keys to Netlify env vars and wire a verified webhook function to update `payments` and `orders.payment_status`.

## 5. Running Tests

```bash
npm run test:functions
npm run test:ecommerce
```
