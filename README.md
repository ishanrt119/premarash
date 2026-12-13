# PREMARASH — The Touch of Love

Full-stack digital storefront and admin portal for **PREMARASH**, a heritage-inspired Indian lifestyle and gifting brand offering **Jewellery**, **Gift Hampers**, and **Candles** across accessible price brackets.

## Project Structure

```text
premarash/
├── index.html                        # Public storefront (HTML5 + CSS3 + Vanilla JS)
├── admin.html                        # Admin Portal (/admin)
├── logo.PNG                          # Brand logo
├── package.json                      # Dependencies (@supabase/server, @supabase/supabase-js)
├── .env.example                      # Environment variable template (placeholders only)
├── netlify.toml                      # Redirects (/admin, /api/*) & security headers
├── supabase/
│   ├── schema.sql                    # PostgreSQL schema, triggers, RLS, Storage bucket
│   └── seed.sql                      # Optional starter categories, occasions & sample products
├── netlify/
│   └── functions/
│       ├── _lib/supabase.mjs         # @supabase/server JWT/JWKS verification & RLS client helpers
│       ├── get-products.mjs          # Public active catalogue endpoint (publishable RLS client)
│       ├── submit-enquiry.mjs        # Public enquiry (RLS) & bag order-request submission
│       ├── admin-auth.mjs            # Admin login & JWT/JWKS session verification
│       ├── manage-products.mjs       # Protected product CRUD (user-scoped RLS client)
│       ├── manage-enquiries.mjs      # Protected enquiry review & status updates (user-scoped RLS)
│       └── upload-image.mjs          # Protected image upload to Supabase Storage (user-scoped RLS)
└── README.md
```

## 1. Supabase Setup

1. Create a free project on [Supabase](https://supabase.com).
2. Open **SQL Editor** and execute `supabase/schema.sql`.
   - Creates `categories`, `occasions`, `products`, `enquiries`, `customers`, `orders`, `order_items`, and `admin_profiles`.
   - Enables **Row Level Security (RLS)** on all tables.
   - Creates the public `product-images` Storage bucket with admin-only write policies.
3. *(Optional Demo Inventory)* Run `supabase/seed.sql` to populate the 3 core categories (`Jewellery`, `Gift Hampers`, `Candles`), 8 occasions, and 9 clearly labelled sample starter products spanning all budget brackets (`Under ₹499` through `₹2,000+`). Delete or edit them from `/admin` once real inventory is added.
4. **Create your first Admin user**:
   - In Supabase **Authentication → Users**, click **Add user** (email + password) and copy the new user's UUID.
   - In **SQL Editor**, run:
     ```sql
     insert into public.admin_profiles (id, email, full_name, role, is_active)
     values ('PASTE-USER-UUID-HERE', 'admin@yourdomain.com', 'Premarash Admin', 'admin', true);
     ```

## 2. Netlify Deployment (GitHub-Connected)

1. Push this repository to GitHub.
2. Connect the repository in **Netlify → Add new site → Import an existing project**.
   - Build command: *(leave empty)*
   - Publish directory: `.`
   - Functions directory: `netlify/functions` (already configured in `netlify.toml`)
3. Add the following **Environment Variables** in **Netlify → Site configuration → Environment variables** (also listed in `.env.example`):
   - `SUPABASE_URL` — Project URL (`https://<project-ref>.supabase.co`)
   - `SUPABASE_PUBLISHABLE_KEY` — Publishable key (`sb_publishable_...`, respects RLS)
   - `SUPABASE_SECRET_KEY` — Secret key (`sb_secret_...`, server-side only; never expose to frontend)
   - `SUPABASE_JWKS_URL` — JWKS endpoint (`https://<project-ref>.supabase.co/auth/v1/.well-known/jwks.json`) for local cryptographic JWT verification via `@supabase/server`
4. Trigger a deploy. Netlify automatically installs `package.json` dependencies (`@supabase/server`, `@supabase/supabase-js`) for the functions bundler. Your storefront will be live at `/` and the admin portal at `/admin`.

## 3. Storefront Business Configuration

Open `index.html` and update `SITE_CONFIG` near the top of `<script>`:
- `whatsappNumber`: Official business WhatsApp number (country code + digits, e.g. `"9198XXXXXXXX"`).
- `instagram.url`: Official Instagram profile URL.
- `contact`: Email and phone display strings.

## 4. Security & Future E-Commerce Notes

- **Zero frontend secrets**: Neither `index.html` nor `admin.html` contains Supabase keys. All privileged operations run through Netlify Functions after verifying Supabase Auth + `admin_profiles`.
- **Order Requests**: Without a configured payment gateway, the Shopping Bag submits `order_request` records into `enquiries` + `orders` / `order_items` (`payment_status = 'unpaid'`) without falsely claiming payment succeeded.
- **Future Payments**: The `customers`, `orders`, and `order_items` tables are ready for Razorpay verification webhooks, GST invoicing, and shipment tracking.

