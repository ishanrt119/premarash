import assert from "node:assert/strict";
import { exportJWK, generateKeyPair, SignJWT } from "jose";

import { handler as getProducts } from "../netlify/functions/get-products.mjs";
import { handler as submitEnquiry } from "../netlify/functions/submit-enquiry.mjs";
import { handler as adminAuth } from "../netlify/functions/admin-auth.mjs";
import { handler as manageProducts } from "../netlify/functions/manage-products.mjs";
import { handler as manageEnquiries } from "../netlify/functions/manage-enquiries.mjs";
import { handler as uploadImage } from "../netlify/functions/upload-image.mjs";

const SUPABASE_URL = "https://mock.supabase.co";
const PUBLISHABLE_KEY = "sb_publishable_test_key";
const SECRET_KEY = "sb_secret_test_key";
const JWKS_URL = `${SUPABASE_URL}/auth/v1/.well-known/jwks.json`;

process.env.SUPABASE_URL = SUPABASE_URL;
process.env.SUPABASE_PUBLISHABLE_KEY = PUBLISHABLE_KEY;
process.env.SUPABASE_SECRET_KEY = SECRET_KEY;
process.env.SUPABASE_JWKS_URL = JWKS_URL;

// 1. Generate real ES256 keypair + JWKS
const { publicKey, privateKey } = await generateKeyPair("ES256");
const publicJwk = await exportJWK(publicKey);
publicJwk.kid = "premarash-test-kid-1";
publicJwk.alg = "ES256";
publicJwk.use = "sig";

const { privateKey: roguePrivateKey } = await generateKeyPair("ES256");

async function mintJwt({ sub, email, exp = "1h", key = privateKey }) {
  return new SignJWT({ email, role: "authenticated" })
    .setProtectedHeader({ alg: "ES256", kid: "premarash-test-kid-1" })
    .setSubject(sub)
    .setIssuer(`${SUPABASE_URL}/auth/v1`)
    .setAudience("authenticated")
    .setIssuedAt()
    .setExpirationTime(exp)
    .sign(key);
}

const adminJwt = await mintJwt({ sub: "admin-uid-1", email: "admin@premarash.test" });
const nonAdminJwt = await mintJwt({ sub: "user-uid-9", email: "customer@premarash.test" });
const expiredJwt = await mintJwt({ sub: "admin-uid-1", email: "admin@premarash.test", exp: "-5m" });
const tamperedJwt = await mintJwt({ sub: "admin-uid-1", email: "admin@premarash.test", key: roguePrivateKey });

// In-memory Supabase database + RLS header tracker
const db = {
  categories: [
    { id: "cat-1", name: "Jewellery", slug: "jewellery", description: "", sort_order: 1 },
    { id: "cat-2", name: "Gift Hampers", slug: "gift-hampers", description: "", sort_order: 2 },
    { id: "cat-3", name: "Candles", slug: "candles", description: "", sort_order: 3 }
  ],
  occasions: [{ id: "occ-1", name: "Birthday", slug: "birthday", subtitle: "", sort_order: 1 }],
  products: [
    {
      id: "prod-1",
      name: "Timeless Details",
      slug: "timeless-details",
      description: "Ring box.",
      category_id: "cat-1",
      subcategory: "Rings",
      price: 449,
      original_price: null,
      images: ["https://example.com/1.jpg"],
      featured_image: "https://example.com/1.jpg",
      occasion_tags: ["Birthday"],
      recipient_tags: ["Gifts for Her"],
      stock_status: "in_stock",
      is_featured: true,
      is_bestseller: false,
      is_new_arrival: true,
      is_active: true,
      created_at: "2026-12-01T00:00:00Z"
    }
  ],
  enquiries: [],
  orders: [],
  order_items: [],
  admin_profiles: [
    { id: "admin-uid-1", email: "admin@premarash.test", full_name: "Owner", role: "admin", is_active: true }
  ]
};

const rlsAuditLog = [];

globalThis.fetch = async (input, init = {}) => {
  const urlObj = new URL(String(input));
  const method = (init.method || "GET").toUpperCase();
  const hdrs = Object.fromEntries(new Headers(init.headers || {}).entries());

  const respond = (status, data) =>
    new Response(data === null ? null : JSON.stringify(data), {
      status,
      headers: { "Content-Type": "application/json" }
    });

  // JWKS endpoint
  if (urlObj.pathname === "/auth/v1/.well-known/jwks.json") {
    return respond(200, { keys: [publicJwk] });
  }

  // Supabase Auth password sign-in
  if (urlObj.pathname === "/auth/v1/token") {
    const body = JSON.parse(init.body);
    if (body.email === "admin@premarash.test" && body.password === "Secret123!") {
      return respond(200, {
        access_token: adminJwt,
        token_type: "bearer",
        expires_in: 3600,
        refresh_token: "mock-refresh",
        user: { id: "admin-uid-1", email: body.email }
      });
    }
    if (body.email === "customer@premarash.test" && body.password === "User123!") {
      return respond(200, {
        access_token: nonAdminJwt,
        token_type: "bearer",
        expires_in: 3600,
        refresh_token: "mock-refresh",
        user: { id: "user-uid-9", email: body.email }
      });
    }
    return respond(400, { error: "invalid_grant", error_description: "Invalid login credentials" });
  }

  // Supabase Storage upload
  if (urlObj.pathname.startsWith("/storage/v1/object/product-images/")) {
    rlsAuditLog.push({
      op: `STORAGE:${method}`,
      apikey: hdrs.apikey,
      auth: hdrs.authorization
    });
    // Enforce RLS: only adminJwt can upload
    if (hdrs.authorization !== `Bearer ${adminJwt}` || hdrs.apikey !== PUBLISHABLE_KEY) {
      return respond(403, { error: "new row violates row-level security policy" });
    }
    return respond(200, { Key: urlObj.pathname.replace("/storage/v1/object/", "") });
  }

  // Supabase PostgREST emulation
  const table = urlObj.pathname.replace("/rest/v1/", "");
  const apikey = hdrs.apikey;
  const auth = hdrs.authorization || "";
  const isUserAdmin = auth === `Bearer ${adminJwt}` && apikey === PUBLISHABLE_KEY;
  const isSecretRole = apikey === SECRET_KEY && auth === `Bearer ${SECRET_KEY}`;

  rlsAuditLog.push({ op: `${table}:${method}`, apikey, auth });

  if (table === "admin_profiles" && method === "GET") {
    const idFilter = urlObj.searchParams.get("id")?.replace("eq.", "");
    // Simulates RLS: users only see their own profile row when authenticated
    const authedId = auth === `Bearer ${adminJwt}` ? "admin-uid-1" : auth === `Bearer ${nonAdminJwt}` ? "user-uid-9" : null;
    if (!authedId && !isSecretRole) return respond(200, null);
    const match = db.admin_profiles.find((a) => a.id === idFilter && (isSecretRole || a.id === authedId));
    return respond(200, match || null);
  }

  if (table === "products") {
    if (method === "GET") {
      if (!isUserAdmin && !isSecretRole) {
        // Public RLS: active products only
        const rows = db.products
          .filter((p) => p.is_active)
          .map((p) => ({ ...p, categories: db.categories.find((c) => c.id === p.category_id) }));
        return respond(200, rows);
      }
      const rows = db.products.map((p) => ({ ...p, categories: db.categories.find((c) => c.id === p.category_id) }));
      return respond(200, rows);
    }
    if (!isUserAdmin && !isSecretRole) {
      return respond(403, { message: "new row violates row-level security policy for table \"products\"" });
    }
  }

  if (table === "enquiries") {
    if (method === "POST") {
      const body = JSON.parse(init.body);
      if (body.status !== "pending") {
        return respond(403, { message: "new row violates row-level security policy for table \"enquiries\"" });
      }
      const row = { id: `enq-${Date.now()}`, created_at: new Date().toISOString(), ...body };
      db.enquiries.push(row);
      return respond(201, null); // no .select(), matching public INSERT-only RLS
    }
    if (!isUserAdmin && !isSecretRole) {
      return respond(403, { message: "permission denied for table enquiries" });
    }
  }

  if ((table === "orders" || table === "order_items") && !isUserAdmin && !isSecretRole) {
    return respond(403, { message: `new row violates row-level security policy for table "${table}"` });
  }

  // Generic CRUD for authorized admin/service calls
  if (method === "GET") {
    return respond(200, db[table] || []);
  }
  const payload = init.body ? JSON.parse(init.body) : {};
  if (method === "POST") {
    const items = Array.isArray(payload) ? payload : [payload];
    const created = items.map((it, idx) => ({ id: `${table}-${Date.now()}-${idx}`, created_at: new Date().toISOString(), ...it }));
    db[table].push(...created);
    return respond(201, Array.isArray(payload) ? created : created[0]);
  }
  if (method === "PATCH") {
    const id = urlObj.searchParams.get("id")?.replace("eq.", "");
    const row = db[table].find((r) => r.id === id);
    if (!row) return respond(404, { message: "Not found" });
    Object.assign(row, payload);
    return respond(200, row);
  }
  if (method === "DELETE") {
    const id = urlObj.searchParams.get("id")?.replace("eq.", "");
    db[table] = db[table].filter((r) => r.id !== id);
    return respond(204, null);
  }

  return respond(404, { message: "Unhandled route" });
};

// -------------------- TEST RUNS --------------------

// 1. Public product retrieval (uses publishable key, not secret key)
const pubRes = await getProducts({ httpMethod: "GET", headers: {} });
assert.equal(pubRes.statusCode, 200);
const pubData = JSON.parse(pubRes.body);
assert.equal(pubData.products.length, 1);

// 2. Admin login + non-admin rejection
const badLogin = await adminAuth({
  httpMethod: "POST",
  headers: {},
  body: JSON.stringify({ email: "admin@premarash.test", password: "wrong" })
});
assert.equal(badLogin.statusCode, 401);

const nonAdminLogin = await adminAuth({
  httpMethod: "POST",
  headers: {},
  body: JSON.stringify({ email: "customer@premarash.test", password: "User123!" })
});
assert.equal(nonAdminLogin.statusCode, 403);

const goodLogin = await adminAuth({
  httpMethod: "POST",
  headers: {},
  body: JSON.stringify({ email: "admin@premarash.test", password: "Secret123!" })
});
assert.equal(goodLogin.statusCode, 200);
const loginPayload = JSON.parse(goodLogin.body);
assert.equal(loginPayload.access_token, adminJwt);

// 3. Valid admin JWT session check
const sessionOk = await adminAuth({
  httpMethod: "GET",
  headers: { authorization: `Bearer ${adminJwt}` }
});
assert.equal(sessionOk.statusCode, 200);

// 4. Unauthorized & Forbidden checks (401 / 403) across ALL protected endpoints
for (const [name, fn, evt] of [
  ["manageProducts", manageProducts, { httpMethod: "GET", headers: {} }],
  ["manageEnquiries", manageEnquiries, { httpMethod: "GET", headers: {} }],
  ["uploadImage", uploadImage, { httpMethod: "POST", headers: {}, body: "{}" }]
]) {
  assert.equal((await fn(evt)).statusCode, 401, `${name} missing token should return 401`);
  assert.equal((await fn({ ...evt, headers: { authorization: `Bearer ${expiredJwt}` } })).statusCode, 401, `${name} expired token should return 401`);
  assert.equal((await fn({ ...evt, headers: { authorization: `Bearer ${tamperedJwt}` } })).statusCode, 401, `${name} tampered token should return 401`);
  assert.equal((await fn({ ...evt, headers: { authorization: `Bearer ${nonAdminJwt}` } })).statusCode, 403, `${name} non-admin token should return 403`);
}

// 5. Image upload authorization & MIME check (user-scoped RLS client)
const badMime = await uploadImage({
  httpMethod: "POST",
  headers: { authorization: `Bearer ${adminJwt}` },
  body: JSON.stringify({ mimeType: "text/html", base64: "PGgxPk5PPC9oMT4=" })
});
assert.equal(badMime.statusCode, 400);

const okUpload = await uploadImage({
  httpMethod: "POST",
  headers: { authorization: `Bearer ${adminJwt}` },
  body: JSON.stringify({
    filename: "heritage-bangle.png",
    mimeType: "image/png",
    categorySlug: "jewellery",
    base64: Buffer.from("fake-png-content").toString("base64")
  })
});
assert.equal(okUpload.statusCode, 201);
const uploadedUrl = JSON.parse(okUpload.body).url;
assert.ok(uploadedUrl.includes("/storage/v1/object/public/product-images/products/jewellery/"));

// 6. Product CRUD authorization (user-scoped RLS client)
const createRes = await manageProducts({
  httpMethod: "POST",
  headers: { authorization: `Bearer ${adminJwt}` },
  body: JSON.stringify({
    name: "The Heritage Edit",
    category_id: "cat-1",
    price: 1499,
    images: [uploadedUrl],
    occasion_tags: ["Wedding & Engagement"],
    is_featured: true,
    is_active: true
  })
});
assert.equal(createRes.statusCode, 201);
const createdProd = JSON.parse(createRes.body).product;

const patchRes = await manageProducts({
  httpMethod: "PATCH",
  headers: { authorization: `Bearer ${adminJwt}` },
  body: JSON.stringify({ id: createdProd.id, price: 1399, is_bestseller: true })
});
assert.equal(patchRes.statusCode, 200);
assert.equal(JSON.parse(patchRes.body).product.price, 1399);

// 7. Public Enquiry & Order Request + Admin Enquiry Management
const badEnq = await submitEnquiry({
  httpMethod: "POST",
  headers: {},
  body: JSON.stringify({ name: "A" })
});
assert.equal(badEnq.statusCode, 400);

const okEnq = await submitEnquiry({
  httpMethod: "POST",
  headers: {},
  body: JSON.stringify({
    enquiry_type: "order_request",
    name: "Meera Nair",
    contact_info: "meera@example.com",
    requested_products: [{ product_id: createdProd.id, name: "The Heritage Edit", category: "Jewellery", quantity: 1, unit_price: 1399 }],
    quantity: "1",
    message: "Please gift wrap."
  })
});
assert.equal(okEnq.statusCode, 201);
const enqJson = JSON.parse(okEnq.body);
assert.ok(enqJson.order_number.startsWith("PRM-"));

const listEnq = await manageEnquiries({
  httpMethod: "GET",
  headers: { authorization: `Bearer ${adminJwt}` }
});
assert.equal(listEnq.statusCode, 200);
const enqId = JSON.parse(listEnq.body).enquiries[0].id;

const updEnq = await manageEnquiries({
  httpMethod: "PATCH",
  headers: { authorization: `Bearer ${adminJwt}` },
  body: JSON.stringify({ id: enqId, status: "contacted" })
});
assert.equal(updEnq.statusCode, 200);
assert.equal(JSON.parse(updEnq.body).enquiry.status, "contacted");

// 8. Delete created product
const delRes = await manageProducts({
  httpMethod: "DELETE",
  headers: { authorization: `Bearer ${adminJwt}` },
  queryStringParameters: { id: createdProd.id }
});
assert.equal(delRes.statusCode, 200);

// 9. Verify RLS discipline: ensure products, enquiries, and storage NEVER used SECRET_KEY!
const secretBypassOps = rlsAuditLog.filter(
  (entry) =>
    entry.apikey === SECRET_KEY &&
    !entry.op.startsWith("orders:") &&
    !entry.op.startsWith("order_items:")
);
assert.equal(secretBypassOps.length, 0, `Unexpected secret key usage on RLS-protected tables: ${JSON.stringify(secretBypassOps)}`);

console.log("ALL @supabase/server AUTH, JWKS, RLS & NETLIFY FUNCTION TESTS PASSED:", {
  jwksVerification: "ES256 verified via JWKS",
  authGuards: "401 (missing/expired/tampered) & 403 (non-admin) verified across all admin endpoints",
  rlsDiscipline: "0 RLS bypasses on products, enquiries, admin_profiles, and storage",
  productCrud: "create, read, update, delete passed",
  imageUpload: "MIME guard & Storage upload passed",
  enquiryAndOrderRequest: enqJson.order_number
});

