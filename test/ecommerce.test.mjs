import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { exportJWK, generateKeyPair, SignJWT } from "jose";

import { handler as getProducts } from "../netlify/functions/get-products.mjs";
import { handler as customerAuth } from "../netlify/functions/customer-auth.mjs";
import { handler as customerAccount } from "../netlify/functions/customer-account.mjs";
import { handler as createOrder } from "../netlify/functions/create-order.mjs";
import { handler as customerOrders } from "../netlify/functions/customer-orders.mjs";
import { handler as manageOrders } from "../netlify/functions/manage-orders.mjs";

const ROOT = path.resolve(import.meta.dirname, "..");
const SUPABASE_URL = "https://mock.supabase.co";
const PUBLISHABLE_KEY = "sb_publishable_test_key";
const SECRET_KEY = "sb_secret_test_key";
const JWKS_URL = `${SUPABASE_URL}/auth/v1/.well-known/jwks.json`;

process.env.SUPABASE_URL = SUPABASE_URL;
process.env.SUPABASE_PUBLISHABLE_KEY = PUBLISHABLE_KEY;
process.env.SUPABASE_SECRET_KEY = SECRET_KEY;
process.env.SUPABASE_JWKS_URL = JWKS_URL;
delete process.env.PREMARASH_UPI_ID;
delete process.env.PREMARASH_UPI_NAME;

// Generate real ES256 JWKS keypair + rogue key
const { publicKey, privateKey } = await generateKeyPair("ES256");
const publicJwk = await exportJWK(publicKey);
publicJwk.kid = "premarash-ecom-kid-1";
publicJwk.alg = "ES256";
publicJwk.use = "sig";
const { privateKey: roguePrivateKey } = await generateKeyPair("ES256");

async function mintJwt({ sub, email, exp = "1h", key = privateKey, meta = {} }) {
  return new SignJWT({ email, role: "authenticated", user_metadata: meta })
    .setProtectedHeader({ alg: "ES256", kid: "premarash-ecom-kid-1" })
    .setSubject(sub)
    .setIssuer(`${SUPABASE_URL}/auth/v1`)
    .setAudience("authenticated")
    .setIssuedAt()
    .setExpirationTime(exp)
    .sign(key);
}

const adminJwt = await mintJwt({ sub: "admin-uid-1", email: "admin@premarash.test" });
const expiredJwt = await mintJwt({ sub: "cust-uid-a", email: "ananya@premarash.test", exp: "-5m" });
const tamperedJwt = await mintJwt({ sub: "cust-uid-a", email: "ananya@premarash.test", key: roguePrivateKey });

// In-memory Supabase database + Auth store
const db = {
  authUsers: [
    { id: "admin-uid-1", email: "admin@premarash.test", password: "AdminPass!1", metadata: { full_name: "Owner" } }
  ],
  admin_profiles: [
    { id: "admin-uid-1", email: "admin@premarash.test", full_name: "Owner", role: "admin", is_active: true }
  ],
  categories: [
    { id: "cat-1", name: "Jewellery", slug: "jewellery", description: "", sort_order: 1 },
    { id: "cat-2", name: "Gift Hampers", slug: "gift-hampers", description: "", sort_order: 2 },
    { id: "cat-3", name: "Candles", slug: "candles", description: "", sort_order: 3 }
  ],
  occasions: [
    { id: "occ-1", name: "Birthday", slug: "birthday", subtitle: "", sort_order: 1 }
  ],
  products: [
    {
      id: "prod-1",
      name: "Timeless Details Ring Box",
      slug: "timeless-details",
      description: "Accessible brass keepsake.",
      category_id: "cat-1",
      subcategory: "Rings",
      price: 449,
      original_price: null,
      images: ["https://example.com/1.jpg"],
      featured_image: "https://example.com/1.jpg",
      occasion_tags: ["Birthday"],
      recipient_tags: ["Gifts for Her"],
      stock_status: "in_stock",
      stock_quantity: 3,
      is_featured: true,
      is_bestseller: true,
      is_new_arrival: false,
      is_active: true,
      created_at: "2026-12-01T00:00:00Z"
    },
    {
      id: "prod-2",
      name: "Royal Peacock Mehfil Tray",
      slug: "royal-peacock-mehfil-tray",
      description: "Festive gold hamper.",
      category_id: "cat-2",
      subcategory: "Festive Hampers",
      price: 1299,
      original_price: null,
      images: ["IMG_0713.PNG"],
      featured_image: "IMG_0713.PNG",
      occasion_tags: ["Festivals", "Wedding & Engagement"],
      recipient_tags: ["Gifts for Couples"],
      stock_status: "in_stock",
      stock_quantity: 5,
      is_featured: true,
      is_bestseller: true,
      is_new_arrival: false,
      is_active: true,
      created_at: "2026-12-01T00:00:00Z"
    },
    {
      id: "prod-3",
      name: "Bespoke Bridal Trousseau",
      slug: "bespoke-bridal",
      description: "Enquire only hamper.",
      category_id: "cat-2",
      subcategory: "Wedding",
      price: null,
      original_price: null,
      images: ["IMG_0712.PNG"],
      featured_image: "IMG_0712.PNG",
      occasion_tags: ["Wedding & Engagement"],
      recipient_tags: ["Gifts for Couples"],
      stock_status: "in_stock",
      stock_quantity: 10,
      is_featured: false,
      is_bestseller: false,
      is_new_arrival: false,
      is_active: true,
      created_at: "2026-12-01T00:00:00Z"
    },
    {
      id: "prod-4",
      name: "Out Of Stock Candle",
      slug: "oos-candle",
      description: "Sold out.",
      category_id: "cat-3",
      subcategory: "Candles",
      price: 599,
      original_price: null,
      images: [],
      featured_image: "",
      occasion_tags: [],
      recipient_tags: [],
      stock_status: "out_of_stock",
      stock_quantity: 0,
      is_featured: false,
      is_bestseller: false,
      is_new_arrival: false,
      is_active: true,
      created_at: "2026-12-01T00:00:00Z"
    },
    {
      id: "prod-5",
      name: "Hidden Draft Candle",
      slug: "hidden-draft",
      description: "Inactive.",
      category_id: "cat-3",
      subcategory: "Candles",
      price: 399,
      original_price: null,
      images: [],
      featured_image: "",
      occasion_tags: [],
      recipient_tags: [],
      stock_status: "in_stock",
      stock_quantity: 5,
      is_featured: false,
      is_bestseller: false,
      is_new_arrival: false,
      is_active: false,
      created_at: "2026-12-01T00:00:00Z"
    }
  ],
  customers: [],
  customer_addresses: [],
  orders: [],
  order_items: [],
  payments: [],
  order_audit_logs: []
};

let seqCounter = 1;
const tokenToSub = new Map([[adminJwt, "admin-uid-1"]]);

function matchesFilters(row, searchParams) {
  for (const [k, rawVal] of searchParams.entries()) {
    if (["select", "order", "limit", "on_conflict"].includes(k)) continue;
    if (rawVal.startsWith("eq.")) {
      const expected = rawVal.slice(3);
      if (expected === "true" || expected === "false") {
        if (String(Boolean(row[k])) !== expected) return false;
      } else if (String(row[k] ?? "") !== expected) {
        return false;
      }
    } else if (rawVal.startsWith("neq.")) {
      const excluded = rawVal.slice(4);
      if (String(row[k] ?? "") === excluded) return false;
    } else if (rawVal.startsWith("in.(") && rawVal.endsWith(")")) {
      const list = rawVal.slice(4, -1).split(",").map((s) => s.replace(/^"|"$/g, ""));
      if (!list.includes(String(row[k] ?? ""))) return false;
    }
  }
  return true;
}

function hydrateRow(table, row, selectParam) {
  const out = { ...row };
  if (table === "products") {
    out.categories = db.categories.find((c) => c.id === row.category_id) || null;
  }
  if (table === "orders" && selectParam) {
    if (selectParam.includes("order_items")) {
      out.order_items = db.order_items.filter((it) => it.order_id === row.id);
    }
    if (selectParam.includes("payments")) {
      out.payments = db.payments.filter((p) => p.order_id === row.id);
    }
    if (selectParam.includes("order_audit_logs")) {
      out.order_audit_logs = db.order_audit_logs.filter((l) => l.order_id === row.id);
    }
  }
  return out;
}

globalThis.fetch = async (input, init = {}) => {
  const urlObj = new URL(String(input));
  const method = (init.method || "GET").toUpperCase();
  const hdrs = Object.fromEntries(new Headers(init.headers || {}).entries());
  const respond = (status, data) =>
    new Response(data === null ? null : JSON.stringify(data), {
      status,
      headers: { "Content-Type": "application/json" }
    });

  if (urlObj.pathname === "/auth/v1/.well-known/jwks.json") {
    return respond(200, { keys: [publicJwk] });
  }

  // Supabase Admin createUser (instant email-confirmed registration)
  if (urlObj.pathname === "/auth/v1/admin/users" && method === "POST") {
    if (hdrs.apikey !== SECRET_KEY || hdrs.authorization !== `Bearer ${SECRET_KEY}`) {
      return respond(403, { error: "not_admin", message: "User not allowed" });
    }
    const body = JSON.parse(init.body || "{}");
    const email = String(body.email || "").toLowerCase();
    if (db.authUsers.some((u) => u.email === email)) {
      return respond(422, { msg: "A user with this email address has already been registered", error_code: "email_exists" });
    }
    const id = `cust-uid-${seqCounter++}`;
    const meta = body.user_metadata || {};
    const user = {
      id,
      email,
      password: body.password,
      email_confirmed_at: body.email_confirm ? new Date().toISOString() : null,
      user_metadata: meta
    };
    db.authUsers.push(user);
    return respond(200, {
      id,
      email,
      email_confirmed_at: user.email_confirmed_at,
      user_metadata: meta
    });
  }

  // Supabase Auth Signup (requires email verification if caller hits /signup directly when confirmation enabled)
  if (urlObj.pathname === "/auth/v1/signup") {
    const body = JSON.parse(init.body || "{}");
    const email = String(body.email || "").toLowerCase();
    if (db.authUsers.some((u) => u.email === email)) {
      return respond(400, { msg: "User already registered" });
    }
    const id = `cust-uid-${seqCounter++}`;
    const meta = body.data || {};
    const user = { id, email, password: body.password, user_metadata: meta };
    db.authUsers.push(user);
    return respond(200, { user: { id, email, user_metadata: meta }, session: null });
  }

  // Supabase Auth Token (password or refresh_token)
  if (urlObj.pathname === "/auth/v1/token") {
    const body = JSON.parse(init.body || "{}");
    const grantType = urlObj.searchParams.get("grant_type") || "password";
    if (grantType === "refresh_token") {
      const uid = String(body.refresh_token || "").replace("refresh-", "");
      const u = db.authUsers.find((x) => x.id === uid);
      if (!u) return respond(400, { error: "invalid_grant", error_description: "Invalid refresh token" });
      const access_token = await mintJwt({ sub: u.id, email: u.email, meta: u.user_metadata });
      tokenToSub.set(access_token, u.id);
      return respond(200, { access_token, refresh_token: `refresh-${u.id}`, expires_in: 3600, user: u });
    }
    const u = db.authUsers.find((x) => x.email === String(body.email || "").toLowerCase() && x.password === body.password);
    if (!u) return respond(400, { error: "invalid_grant", error_description: "Invalid login credentials" });
    const access_token = await mintJwt({ sub: u.id, email: u.email, meta: u.user_metadata });
    tokenToSub.set(access_token, u.id);
    return respond(200, { access_token, refresh_token: `refresh-${u.id}`, expires_in: 3600, user: u });
  }

  // Forgot password recover
  if (urlObj.pathname === "/auth/v1/recover") {
    return respond(200, {});
  }

  // Update password via PUT /auth/v1/user
  if (urlObj.pathname === "/auth/v1/user" && method === "PUT") {
    const token = (hdrs.authorization || "").replace(/^Bearer\s+/i, "");
    const uid = tokenToSub.get(token);
    if (!uid) return respond(401, { msg: "Invalid token" });
    const body = JSON.parse(init.body || "{}");
    const u = db.authUsers.find((x) => x.id === uid);
    if (u && body.password) u.password = body.password;
    return respond(200, { id: uid, email: u?.email });
  }

  // Atomic Order Creation RPC
  if (urlObj.pathname === "/rest/v1/rpc/create_ecommerce_order" && method === "POST") {
    const args = JSON.parse(init.body || "{}");
    if (hdrs.apikey !== SECRET_KEY) return respond(403, { message: "permission denied" });

    if (args.p_idempotency_key) {
      const existing = db.orders.find(
        (o) => o.auth_user_id === args.p_auth_user_id && o.idempotency_key === args.p_idempotency_key
      );
      if (existing) {
        return respond(200, {
          order_id: existing.id,
          order_number: existing.order_number,
          subtotal: existing.subtotal,
          shipping_amount: existing.shipping_amount,
          discount_amount: existing.discount_amount,
          final_amount: existing.final_amount,
          status: existing.status,
          payment_status: existing.payment_status,
          deduplicated: true
        });
      }
    }

    let subtotal = 0;
    const itemSnapshots = [];
    for (const item of args.p_items) {
      const prod = db.products.find((p) => p.id === item.product_id);
      if (!prod || !prod.is_active) return respond(400, { message: "Selected product is no longer available" });
      if (prod.stock_status === "out_of_stock") return respond(400, { message: `Product "${prod.name}" is out of stock` });
      if (prod.price === null || prod.price <= 0) return respond(400, { message: "Require enquiry" });
      if (prod.stock_quantity !== null && prod.stock_quantity < item.quantity) {
        return respond(400, { message: `Insufficient stock for "${prod.name}". Only ${prod.stock_quantity} remaining.` });
      }
      const lineTotal = Number((prod.price * item.quantity).toFixed(2));
      subtotal += lineTotal;
      itemSnapshots.push({ prod, qty: item.quantity, variant: item.variant || "", lineTotal });
    }

    // Decrement stock inside atomic transaction
    for (const snap of itemSnapshots) {
      if (snap.prod.stock_quantity !== null) {
        snap.prod.stock_quantity -= snap.qty;
        snap.prod.stock_status = snap.prod.stock_quantity <= 0 ? "out_of_stock" : snap.prod.stock_quantity <= 3 ? "low_stock" : "in_stock";
      }
    }

    const shipping = Number(args.p_shipping_amount || 0);
    const discount = Number(args.p_discount_amount || 0);
    const finalAmount = Number((subtotal + shipping - discount).toFixed(2));
    const orderId = `ord-${seqCounter++}`;
    const orderNumber = `PRM-${1000 + seqCounter}`;

    db.orders.push({
      id: orderId,
      order_number: orderNumber,
      customer_id: args.p_customer_id,
      auth_user_id: args.p_auth_user_id,
      customer_name: args.p_customer_snapshot.full_name,
      customer_phone: args.p_customer_snapshot.phone,
      customer_email: args.p_customer_snapshot.email,
      customer_snapshot: args.p_customer_snapshot,
      shipping_address: args.p_shipping_address,
      subtotal,
      shipping_amount: shipping,
      discount_amount: discount,
      final_amount: finalAmount,
      status: "placed",
      payment_method: "upi_qr",
      payment_status: "pending",
      utr_reference: "",
      idempotency_key: args.p_idempotency_key || null,
      notes: args.p_notes || "",
      created_at: new Date().toISOString()
    });

    for (const snap of itemSnapshots) {
      db.order_items.push({
        id: `oi-${seqCounter++}`,
        order_id: orderId,
        product_id: snap.prod.id,
        product_name: snap.prod.name,
        product_image: snap.prod.featured_image || "",
        variant: snap.variant,
        quantity: snap.qty,
        unit_price: snap.prod.price,
        line_total: snap.lineTotal
      });
    }

    db.payments.push({
      id: `pay-${seqCounter++}`,
      order_id: orderId,
      auth_user_id: args.p_auth_user_id,
      method: "upi_qr",
      amount: finalAmount,
      currency: "INR",
      status: "pending",
      upi_uri: "",
      utr_reference: ""
    });

    db.order_audit_logs.push({
      id: `log-${seqCounter++}`,
      order_id: orderId,
      actor_id: args.p_auth_user_id,
      actor_role: "customer",
      action: "order_placed",
      notes: "Order created via online UPI checkout.",
      created_at: new Date().toISOString()
    });

    return respond(200, {
      order_id: orderId,
      order_number: orderNumber,
      subtotal,
      shipping_amount: shipping,
      discount_amount: discount,
      final_amount: finalAmount,
      status: "placed",
      payment_status: "pending",
      deduplicated: false
    });
  }

  // PostgREST tables with strict RLS emulation
  const table = urlObj.pathname.replace("/rest/v1/", "");
  const apikey = hdrs.apikey;
  const authHeader = hdrs.authorization || "";
  const token = authHeader.replace(/^Bearer\s+/i, "");
  const callerUid = tokenToSub.get(token) || null;
  const isSecretRole = apikey === SECRET_KEY && authHeader === `Bearer ${SECRET_KEY}`;
  const isCallerAdmin = Boolean(
    callerUid && db.admin_profiles.some((a) => a.id === callerUid && a.is_active)
  );
  const acceptSingle = (hdrs.accept || "").includes("application/vnd.pgrst.object+json");
  const selectParam = urlObj.searchParams.get("select") || "*";

  if (!db[table]) return respond(404, { message: `Unknown table ${table}` });

  // Enforce RLS per table
  let scopedRows = db[table];
  if (!isSecretRole) {
    if (table === "products" && method === "GET") {
      scopedRows = isCallerAdmin ? db.products : db.products.filter((p) => p.is_active);
    } else if (table === "admin_profiles") {
      scopedRows = callerUid ? db.admin_profiles.filter((a) => a.id === callerUid) : [];
    } else if (table === "customers") {
      if (!callerUid) return respond(403, { message: "RLS denied" });
      if (method === "POST") {
        const body = JSON.parse(init.body || "{}");
        if (body.auth_user_id !== callerUid) return respond(403, { message: "RLS denied" });
      }
      scopedRows = isCallerAdmin ? db.customers : db.customers.filter((c) => c.auth_user_id === callerUid);
    } else if (table === "customer_addresses") {
      if (!callerUid) return respond(403, { message: "RLS denied" });
      scopedRows = db.customer_addresses.filter((a) => a.auth_user_id === callerUid);
    } else if (["orders", "order_items", "payments", "order_audit_logs"].includes(table)) {
      if (!callerUid) return respond(403, { message: "RLS denied" });
      if (method !== "GET" && !isCallerAdmin) {
        return respond(403, { message: `Customers cannot write directly to ${table}` });
      }
      if (!isCallerAdmin) {
        if (table === "orders" || table === "payments") {
          scopedRows = db[table].filter((r) => r.auth_user_id === callerUid);
        } else {
          const ownIds = new Set(db.orders.filter((o) => o.auth_user_id === callerUid).map((o) => o.id));
          scopedRows = db[table].filter((r) => ownIds.has(r.order_id));
        }
      }
    }
  }

  if (method === "GET") {
    let matched = scopedRows.filter((r) => matchesFilters(r, urlObj.searchParams));
    matched = matched.map((r) => hydrateRow(table, r, selectParam));
    if (acceptSingle) {
      if (matched.length === 0) return respond(200, null);
      return respond(200, matched[0]);
    }
    return respond(200, matched);
  }

  if (method === "POST") {
    const payload = JSON.parse(init.body || "{}");
    const items = Array.isArray(payload) ? payload : [payload];
    const created = items.map((it) => {
      if (table === "customers" && urlObj.searchParams.get("on_conflict") === "auth_user_id") {
        const existing = db.customers.find((c) => c.auth_user_id === it.auth_user_id);
        if (existing) {
          Object.assign(existing, it);
          return existing;
        }
      }
      const row = { id: `${table}-${seqCounter++}`, created_at: new Date().toISOString(), ...it };
      db[table].push(row);
      return row;
    });
    if (acceptSingle) return respond(201, created[0]);
    return respond(201, Array.isArray(payload) ? created : created[0]);
  }

  if (method === "PATCH") {
    const payload = JSON.parse(init.body || "{}");
    const targets = scopedRows.filter((r) => matchesFilters(r, urlObj.searchParams));
    for (const r of targets) {
      Object.assign(r, payload, { updated_at: new Date().toISOString() });
    }
    const hydrated = targets.map((r) => hydrateRow(table, r, selectParam));
    if (acceptSingle) return respond(200, hydrated[0] || null);
    return respond(200, hydrated);
  }

  if (method === "DELETE") {
    const targets = new Set(scopedRows.filter((r) => matchesFilters(r, urlObj.searchParams)).map((r) => r.id));
    db[table] = db[table].filter((r) => !targets.has(r.id));
    return respond(204, null);
  }

  return respond(404, { message: "Unhandled route" });
};

// =========================================================================
// RUN FULL E-COMMERCE WORKFLOW TEST SUITE
// =========================================================================

// 1. Browse products without login -> stock_quantity returned, inactive hidden
const catRes = await getProducts({ httpMethod: "GET", headers: {} });
assert.equal(catRes.statusCode, 200);
const catBody = JSON.parse(catRes.body);
assert.equal(catBody.products.length, 4);
assert.equal(catBody.products.find((p) => p.id === "prod-1").stock_quantity, 3);
assert.equal(catBody.products.some((p) => p.id === "prod-5"), false);

// 2. Customer signup validations + instant session (no email verification) + duplicate prevention
const shortNameSignup = await customerAuth({
  httpMethod: "POST",
  headers: {},
  body: JSON.stringify({ action: "signup", full_name: " A ", email: "ananya@premarash.test", password: "Password1!", confirm_password: "Password1!" })
});
assert.equal(shortNameSignup.statusCode, 400);
assert.equal(JSON.parse(shortNameSignup.body).field, "full_name");

const badEmailSignup = await customerAuth({
  httpMethod: "POST",
  headers: {},
  body: JSON.stringify({ action: "signup", full_name: "Ananya", email: "not-an-email", password: "Password1!", confirm_password: "Password1!" })
});
assert.equal(badEmailSignup.statusCode, 400);
assert.equal(JSON.parse(badEmailSignup.body).field, "email");

for (const weakPwd of ["short1!", "lowercase1!", "UPPERCASE1!", "NoDigits!!", "NoSpecial123"]) {
  const weakRes = await customerAuth({
    httpMethod: "POST",
    headers: {},
    body: JSON.stringify({ action: "signup", full_name: "Ananya", email: "weak@premarash.test", password: weakPwd, confirm_password: weakPwd })
  });
  assert.equal(weakRes.statusCode, 400, `Weak password "${weakPwd}" must fail`);
  assert.equal(JSON.parse(weakRes.body).field, "password");
  assert.equal(weakRes.body.includes(weakPwd), false, "Error response must never expose password");
}

const mismatchPwdSignup = await customerAuth({
  httpMethod: "POST",
  headers: {},
  body: JSON.stringify({ action: "signup", full_name: "Ananya", email: "mismatch@premarash.test", password: "Password1!", confirm_password: "Password2!" })
});
assert.equal(mismatchPwdSignup.statusCode, 400);
assert.equal(JSON.parse(mismatchPwdSignup.body).field, "confirm_password");

const badPhoneSignup = await customerAuth({
  httpMethod: "POST",
  headers: {},
  body: JSON.stringify({ action: "signup", full_name: "Ananya", email: "bad@premarash.test", phone: "12345", password: "Password1!", confirm_password: "Password1!" })
});
assert.equal(badPhoneSignup.statusCode, 400);
assert.equal(JSON.parse(badPhoneSignup.body).field, "phone");

// Instant registration without phone & without email verification, trimming whitespace
const instantNoPhone = await customerAuth({
  httpMethod: "POST",
  headers: {},
  body: JSON.stringify({
    action: "signup",
    full_name: "  Meera Kapoor  ",
    email: "  Meera@Premarash.Test  ",
    password: "Password1!",
    confirm_password: "Password1!"
  })
});
assert.equal(instantNoPhone.statusCode, 201);
const meeraBody = JSON.parse(instantNoPhone.body);
assert.equal(meeraBody.requires_verification, false);
assert.equal(meeraBody.message, "Account created successfully! Welcome to PREMARASH.");
assert.ok(meeraBody.access_token);
assert.equal(meeraBody.customer.full_name, "Meera Kapoor");
assert.equal(meeraBody.customer.email, "meera@premarash.test");
assert.equal(db.customers.length, 1);

// Verify newly registered user can immediately access authenticated endpoints (no verification needed)
const meeraSessionCheck = await customerAuth({
  httpMethod: "GET",
  headers: { authorization: `Bearer ${meeraBody.access_token}` }
});
assert.equal(meeraSessionCheck.statusCode, 200);
assert.equal(JSON.parse(meeraSessionCheck.body).authenticated, true);

// Duplicate email prevention (case-insensitive / trimmed)
const dupEmailRes = await customerAuth({
  httpMethod: "POST",
  headers: {},
  body: JSON.stringify({
    action: "signup",
    full_name: "Meera Duplicate",
    email: "MEERA@premarash.test ",
    password: "Password1!",
    confirm_password: "Password1!"
  })
});
assert.equal(dupEmailRes.statusCode, 409);
assert.equal(JSON.parse(dupEmailRes.body).field, "email");

const signupA = await customerAuth({
  httpMethod: "POST",
  headers: {},
  body: JSON.stringify({ action: "signup", full_name: "Ananya Sharma", email: "ananya@premarash.test", phone: "+91 9811122233", password: "Password1!", confirm_password: "Password1!" })
});
assert.equal(signupA.statusCode, 201);
const dataA = JSON.parse(signupA.body);
assert.equal(dataA.requires_verification, false);
assert.equal(dataA.customer.phone, "9811122233");
const tokenA = dataA.access_token;

const signupB = await customerAuth({
  httpMethod: "POST",
  headers: {},
  body: JSON.stringify({ action: "signup", full_name: "Rohan Verma", email: "rohan@premarash.test", phone: "9822233344", password: "Password1!", confirm_password: "Password1!" })
});
assert.equal(signupB.statusCode, 201);
const tokenB = JSON.parse(signupB.body).access_token;

// 3. Invalid login, valid login, session refresh across reload, logout, expired/tampered JWT, forgot/reset/change password
const badLogin = await customerAuth({
  httpMethod: "POST",
  headers: {},
  body: JSON.stringify({ action: "login", email: "ananya@premarash.test", password: "WrongPassword1!" })
});
assert.equal(badLogin.statusCode, 401);

const okLogin = await customerAuth({
  httpMethod: "POST",
  headers: {},
  body: JSON.stringify({ action: "login", email: "ananya@premarash.test", password: "Password1!" })
});
assert.equal(okLogin.statusCode, 200);
const okLoginData = JSON.parse(okLogin.body);
assert.equal(okLoginData.customer.email, "ananya@premarash.test");

// Session persistence / refresh check (simulating page reload)
const refreshSessionRes = await customerAuth({
  httpMethod: "POST",
  headers: {},
  body: JSON.stringify({ action: "refresh", refresh_token: okLoginData.refresh_token })
});
assert.equal(refreshSessionRes.statusCode, 200);
assert.ok(JSON.parse(refreshSessionRes.body).access_token);

const logoutRes = await customerAuth({
  httpMethod: "POST",
  headers: { authorization: `Bearer ${tokenA}` },
  body: JSON.stringify({ action: "logout" })
});
assert.equal(logoutRes.statusCode, 200);

assert.equal((await customerAuth({ httpMethod: "GET", headers: {} })).statusCode, 401);
assert.equal((await customerAuth({ httpMethod: "GET", headers: { authorization: `Bearer ${expiredJwt}` } })).statusCode, 401);
assert.equal((await customerAuth({ httpMethod: "GET", headers: { authorization: `Bearer ${tamperedJwt}` } })).statusCode, 401);

const forgotRes = await customerAuth({
  httpMethod: "POST",
  headers: {},
  body: JSON.stringify({ action: "forgot-password", email: "ananya@premarash.test" })
});
assert.equal(forgotRes.statusCode, 200);

const resetRes = await customerAuth({
  httpMethod: "POST",
  headers: {},
  body: JSON.stringify({ action: "reset-password", access_token: tokenA, new_password: "NewPassword1!" })
});
assert.equal(resetRes.statusCode, 200);

const wrongChangePwd = await customerAuth({
  httpMethod: "POST",
  headers: { authorization: `Bearer ${tokenA}` },
  body: JSON.stringify({ action: "change-password", current_password: "OldWrongPassword1!", new_password: "FinalPassword1!" })
});
assert.equal(wrongChangePwd.statusCode, 401);

const okChangePwd = await customerAuth({
  httpMethod: "POST",
  headers: { authorization: `Bearer ${tokenA}` },
  body: JSON.stringify({ action: "change-password", current_password: "NewPassword1!", new_password: "FinalPassword1!" })
});
assert.equal(okChangePwd.statusCode, 200);

// 4. Customer Account: Saved Addresses (Indian PIN/phone validation), profile edit, isolation
const badPinAddr = await customerAccount({
  httpMethod: "POST",
  headers: { authorization: `Bearer ${tokenA}` },
  body: JSON.stringify({
    full_name: "Ananya Sharma",
    phone: "9811122233",
    house_flat: "A-12",
    street_area: "MG Road",
    city: "Jaipur",
    state: "Rajasthan",
    pin_code: "012345"
  })
});
assert.equal(badPinAddr.statusCode, 400);

const addAddrRes = await customerAccount({
  httpMethod: "POST",
  headers: { authorization: `Bearer ${tokenA}` },
  body: JSON.stringify({
    full_name: "Ananya Sharma",
    phone: "9811122233",
    house_flat: "402 heritage enclave",
    street_area: "C-Scheme",
    landmark: "Near Central Park",
    city: "Jaipur",
    state: "Rajasthan",
    pin_code: "302001"
  })
});
assert.equal(addAddrRes.statusCode, 201);
const addrIdA = JSON.parse(addAddrRes.body).address.id;
assert.equal(JSON.parse(addAddrRes.body).address.is_default, true);

const editProfRes = await customerAccount({
  httpMethod: "PATCH",
  headers: { authorization: `Bearer ${tokenA}` },
  body: JSON.stringify({ resource: "profile", full_name: "Ananya S. Sharma", phone: "9811122233" })
});
assert.equal(editProfRes.statusCode, 200);
assert.equal(JSON.parse(editProfRes.body).profile.full_name, "Ananya S. Sharma");

// Customer B tries to delete Customer A's address -> A's address must still exist
await customerAccount({
  httpMethod: "DELETE",
  headers: { authorization: `Bearer ${tokenB}` },
  queryStringParameters: { address_id: addrIdA }
});
assert.equal(db.customer_addresses.filter((a) => a.id === addrIdA).length, 1);

// 5. Checkout & Order Creation Validation + Server Pricing + Missing UPI Env Test
assert.equal((await createOrder({ httpMethod: "POST", headers: {}, body: "{}" })).statusCode, 401);

const emptyOrder = await createOrder({
  httpMethod: "POST",
  headers: { authorization: `Bearer ${tokenA}` },
  body: JSON.stringify({
    items: [],
    delivery_address: { house_flat: "1", street_area: "A", city: "Jaipur", state: "RJ", pin_code: "302001" }
  })
});
assert.equal(emptyOrder.statusCode, 400);

const invalidPriceOrder = await createOrder({
  httpMethod: "POST",
  headers: { authorization: `Bearer ${tokenA}` },
  body: JSON.stringify({
    items: [{ product_id: "prod-3", quantity: 1 }],
    customer_details: { full_name: "Ananya", phone: "9811122233", email: "ananya@premarash.test" },
    delivery_address: { house_flat: "402", street_area: "C-Scheme", city: "Jaipur", state: "Rajasthan", pin_code: "302001" }
  })
});
assert.equal(invalidPriceOrder.statusCode, 400);

const oosOrder = await createOrder({
  httpMethod: "POST",
  headers: { authorization: `Bearer ${tokenA}` },
  body: JSON.stringify({
    items: [{ product_id: "prod-4", quantity: 1 }],
    customer_details: { full_name: "Ananya", phone: "9811122233", email: "ananya@premarash.test" },
    delivery_address: { house_flat: "402", street_area: "C-Scheme", city: "Jaipur", state: "Rajasthan", pin_code: "302001" }
  })
});
assert.equal(oosOrder.statusCode, 400);

const overStockOrder = await createOrder({
  httpMethod: "POST",
  headers: { authorization: `Bearer ${tokenA}` },
  body: JSON.stringify({
    items: [{ product_id: "prod-1", quantity: 5 }],
    customer_details: { full_name: "Ananya", phone: "9811122233", email: "ananya@premarash.test" },
    delivery_address: { house_flat: "402", street_area: "C-Scheme", city: "Jaipur", state: "Rajasthan", pin_code: "302001" }
  })
});
assert.equal(overStockOrder.statusCode, 409);

// Order 1 (< ₹999) while PREMARASH_UPI_ID is NOT set -> no fake QR!
const order1Res = await createOrder({
  httpMethod: "POST",
  headers: { authorization: `Bearer ${tokenA}` },
  body: JSON.stringify({
    items: [{ product_id: "prod-1", quantity: 1, unit_price: 1 }], // attempted client price tamper = ₹1 (must be ignored!)
    customer_details: { full_name: "Ananya S. Sharma", phone: "9811122233", email: "ananya@premarash.test" },
    delivery_address: { house_flat: "402", street_area: "C-Scheme", city: "Jaipur", state: "Rajasthan", pin_code: "302001" },
    idempotency_key: "idem-order-1"
  })
});
assert.equal(order1Res.statusCode, 201);
const order1Body = JSON.parse(order1Res.body);
assert.equal(order1Body.order.subtotal, 449);
assert.equal(order1Body.order.shipping_amount, 79);
assert.equal(order1Body.order.final_amount, 528);
assert.equal(order1Body.order.payment_status, "pending");
assert.equal(order1Body.order.status, "placed");
assert.equal(order1Body.payment_qr.configured, false);
assert.equal(db.products.find((p) => p.id === "prod-1").stock_quantity, 2);

// Now configure Merchant UPI environment variables & test dynamic QR + Free shipping + Idempotency!
process.env.PREMARASH_UPI_ID = "premarash.store@icici";
process.env.PREMARASH_UPI_NAME = "PREMARASH";

const order2Payload = {
  httpMethod: "POST",
  headers: { authorization: `Bearer ${tokenA}` },
  body: JSON.stringify({
    items: [{ product_id: "prod-2", quantity: 1 }],
    customer_details: { full_name: "Ananya S. Sharma", phone: "9811122233", email: "ananya@premarash.test" },
    delivery_address: { house_flat: "402", street_area: "C-Scheme", city: "Jaipur", state: "Rajasthan", pin_code: "302001" },
    idempotency_key: "idem-order-2"
  })
};
const order2Res = await createOrder(order2Payload);
assert.equal(order2Res.statusCode, 201);
const order2Body = JSON.parse(order2Res.body);
assert.equal(order2Body.order.subtotal, 1299);
assert.equal(order2Body.order.shipping_amount, 0);
assert.equal(order2Body.order.final_amount, 1299);
assert.equal(order2Body.payment_qr.configured, true);
assert.ok(order2Body.payment_qr.upi_uri.includes("am=1299.00"));
assert.ok(order2Body.payment_qr.upi_uri.includes("pa=premarash.store%40icici"));
assert.ok(order2Body.payment_qr.upi_uri.includes(`tr=${order2Body.order.order_number}`));
assert.ok(order2Body.payment_qr.qr_data_url.startsWith("data:image/png;base64,"));
assert.equal(db.products.find((p) => p.id === "prod-2").stock_quantity, 4);

// Duplicate submission with same idempotency key does NOT create duplicate order or double-decrement stock
const dupOrder2Res = await createOrder(order2Payload);
assert.equal(dupOrder2Res.statusCode, 201);
assert.equal(JSON.parse(dupOrder2Res.body).order.id, order2Body.order.id);
assert.equal(db.products.find((p) => p.id === "prod-2").stock_quantity, 4);

// 6. Cross-Customer Isolation + UTR Submission Flow
const crossRead = await customerOrders({
  httpMethod: "GET",
  headers: { authorization: `Bearer ${tokenB}` },
  queryStringParameters: { order_id: order2Body.order.id }
});
assert.equal(crossRead.statusCode, 404);

const crossUtr = await customerOrders({
  httpMethod: "POST",
  headers: { authorization: `Bearer ${tokenB}` },
  body: JSON.stringify({ order_id: order2Body.order.id, utr_reference: "435219804321" })
});
assert.equal(crossUtr.statusCode, 404);

const badUtr = await customerOrders({
  httpMethod: "POST",
  headers: { authorization: `Bearer ${tokenA}` },
  body: JSON.stringify({ order_id: order2Body.order.id, utr_reference: "12" })
});
assert.equal(badUtr.statusCode, 400);

const goodUtr = await customerOrders({
  httpMethod: "POST",
  headers: { authorization: `Bearer ${tokenA}` },
  body: JSON.stringify({ order_id: order2Body.order.id, utr_reference: "435219804321" })
});
assert.equal(goodUtr.statusCode, 200);
const utrData = JSON.parse(goodUtr.body);
// CRITICAL: Submitting UTR must NEVER mark payment as paid!
assert.equal(utrData.payment_status, "pending_verification");
assert.equal(db.orders.find((o) => o.id === order2Body.order.id).payment_status, "pending_verification");

// Customer B places own order & attempts to reuse Customer A's UTR -> 409 Conflict!
const orderBRes = await createOrder({
  httpMethod: "POST",
  headers: { authorization: `Bearer ${tokenB}` },
  body: JSON.stringify({
    items: [{ product_id: "prod-1", quantity: 1 }],
    customer_details: { full_name: "Rohan Verma", phone: "9822233344", email: "rohan@premarash.test" },
    delivery_address: { house_flat: "12B", street_area: "Indiranagar", city: "Bengaluru", state: "Karnataka", pin_code: "560038" }
  })
});
assert.equal(orderBRes.statusCode, 201);
const orderBId = JSON.parse(orderBRes.body).order.id;
assert.equal(db.products.find((p) => p.id === "prod-1").stock_quantity, 1);

const reusedUtr = await customerOrders({
  httpMethod: "POST",
  headers: { authorization: `Bearer ${tokenB}` },
  body: JSON.stringify({ order_id: orderBId, utr_reference: "435219804321" })
});
assert.equal(reusedUtr.statusCode, 409);

// 7. Admin Order Management & Manual UPI Verification
assert.equal((await manageOrders({ httpMethod: "GET", headers: {} })).statusCode, 401);
assert.equal((await manageOrders({ httpMethod: "GET", headers: { authorization: `Bearer ${tokenA}` } })).statusCode, 403);
assert.equal((await manageOrders({
  httpMethod: "PATCH",
  headers: { authorization: `Bearer ${tokenA}` },
  body: JSON.stringify({ order_id: order2Body.order.id, action: "verify_payment" })
})).statusCode, 403);

const adminListOrders = await manageOrders({
  httpMethod: "GET",
  headers: { authorization: `Bearer ${adminJwt}` }
});
assert.equal(adminListOrders.statusCode, 200);
assert.equal(JSON.parse(adminListOrders.body).orders.length, 3);

// Admin rejects payment on Order 1 -> payment_status = failed
const rejectRes = await manageOrders({
  httpMethod: "PATCH",
  headers: { authorization: `Bearer ${adminJwt}` },
  body: JSON.stringify({ order_id: order1Body.order.id, action: "reject_payment", notes: "No credit in bank statement" })
});
assert.equal(rejectRes.statusCode, 200);
assert.equal(JSON.parse(rejectRes.body).order.payment_status, "failed");

// Admin cancels Order 1 -> stock for prod-1 restores from 1 -> 2!
const cancelRes = await manageOrders({
  httpMethod: "PATCH",
  headers: { authorization: `Bearer ${adminJwt}` },
  body: JSON.stringify({ order_id: order1Body.order.id, action: "update_status", status: "cancelled", notes: "Unpaid cancellation" })
});
assert.equal(cancelRes.statusCode, 200);
assert.equal(db.products.find((p) => p.id === "prod-1").stock_quantity, 2);

// Admin verifies UPI payment on Order 2 -> payment_status = paid, status = confirmed
const verifyRes = await manageOrders({
  httpMethod: "PATCH",
  headers: { authorization: `Bearer ${adminJwt}` },
  body: JSON.stringify({ order_id: order2Body.order.id, action: "verify_payment", notes: "Matched HDFC statement" })
});
assert.equal(verifyRes.statusCode, 200);
assert.equal(JSON.parse(verifyRes.body).order.payment_status, "paid");
assert.equal(JSON.parse(verifyRes.body).order.status, "confirmed");

// Admin marks Order 2 as shipped -> Customer A sees updated paid & shipped statuses
const shipRes = await manageOrders({
  httpMethod: "PATCH",
  headers: { authorization: `Bearer ${adminJwt}` },
  body: JSON.stringify({ order_id: order2Body.order.id, action: "update_status", status: "shipped", notes: "Dispatched via BlueDart" })
});
assert.equal(shipRes.statusCode, 200);

const customerReadAfter = await customerOrders({
  httpMethod: "GET",
  headers: { authorization: `Bearer ${tokenA}` },
  queryStringParameters: { order_id: order2Body.order.id }
});
assert.equal(customerReadAfter.statusCode, 200);
const updatedCustomerOrder = JSON.parse(customerReadAfter.body).order;
assert.equal(updatedCustomerOrder.payment_status, "paid");
assert.equal(updatedCustomerOrder.status, "shipped");
assert.ok(updatedCustomerOrder.order_audit_logs.some((l) => l.action === "payment_verified"));

// 8. Frontend Syntax, Secret Scan & Instant Registration Flow Verification
for (const htmlFile of ["index.html", "admin.html"]) {
  const html = fs.readFileSync(path.join(ROOT, htmlFile), "utf8");
  assert.equal(html.includes("SUPABASE_SECRET_KEY"), false, `${htmlFile} must never mention SUPABASE_SECRET_KEY`);
  assert.equal(/sb_secret_[a-zA-Z0-9]+/.test(html), false, `${htmlFile} must never contain a secret key`);
  assert.equal(/PREMARASH_UPI_ID/.test(html), false, `${htmlFile} must never embed PREMARASH_UPI_ID`);

  if (htmlFile === "index.html") {
    assert.ok(html.includes("regConfirmPassInput"), "index.html must include Confirm Password field");
    assert.ok(html.includes("validateCustomerPassword"), "index.html must include client password strength validation");
    assert.ok(html.includes("Account created successfully! Welcome to PREMARASH."), "index.html must include welcome message");
    assert.equal(/check your email inbox to verify/i.test(html), false, "index.html must not tell users to verify email");
  }

  const scriptMatches = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)].filter(
    (m) => !/\bsrc\s*=/.test(m[1]) && !/application\/ld\+json/i.test(m[1]) && m[2].trim().length > 0
  );
  assert.ok(scriptMatches.length >= 1, `${htmlFile} must have inline script`);
  for (const m of scriptMatches) {
    // Parse with vm.Script to validate ES syntax strictly
    new vm.Script(m[2], { filename: `${htmlFile}:inline-script` });

    // Verify all static document.getElementById("...") targets exist in the HTML
    const idRefs = [...m[2].matchAll(/document\.getElementById\("([a-zA-Z0-9_-]+)"\)/g)].map((x) => x[1]);
    for (const idName of idRefs) {
      assert.ok(
        new RegExp(`id=["']${idName}["']`).test(html),
        `${htmlFile}: referenced DOM element #${idName} is missing from HTML`
      );
    }
  }
}

console.log("ALL E-COMMERCE PLATFORM TESTS PASSED:", {
  publicCatalog: "active-only & stock_quantity verified",
  customerAuth: "instant registration (no email verification), strong password + confirm validation, duplicate email 409, login, refresh, logout, expired/tampered JWT 401 verified",
  rlsIsolation: "cross-customer order & address read/write/delete isolation verified",
  serverPricingAndStock: "client price tamper ignored, shipping ₹79 (<₹999) / ₹0 (>=₹999), stock lock & idempotency verified",
  upiQrPayment: "unset env -> configured:false (no fake QR); configured env -> NPCI upi://pay URI + real PNG QR for exact amount verified",
  paymentSecurity: "UTR -> pending_verification only; duplicate UTR -> 409; admin verify_payment -> paid + audit log verified",
  adminOrderManagement: "401/403 non-admin rejection, reject_payment, stock restore on cancelled, shipped status sync verified",
  frontendSafety: "index.html & admin.html scripts parsed cleanly with zero leaked secrets"
});
