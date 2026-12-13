/**
 * Shared server-side Supabase integration powered by @supabase/server, @supabase/supabase-js, and qrcode.
 *
 * Environment variables (server-side only):
 * - SUPABASE_URL
 * - SUPABASE_PUBLISHABLE_KEY (falls back to SUPABASE_ANON_KEY if legacy name is set)
 * - SUPABASE_SECRET_KEY (falls back to SUPABASE_SERVICE_ROLE_KEY if legacy name is set)
 * - SUPABASE_JWKS_URL (optional override; defaults to {SUPABASE_URL}/auth/v1/.well-known/jwks.json)
 * - PREMARASH_UPI_ID (merchant VPA for dynamic UPI QR)
 * - PREMARASH_UPI_NAME (merchant display name for UPI)
 */

import { fromSupabaseUrl } from "@supabase/server";
import {
  createAdminClient,
  createContextClient,
  resolveEnv,
  verifyAuth
} from "@supabase/server/core";
import QRCode from "qrcode";

export const FREE_SHIPPING_THRESHOLD = 999;
export const STANDARD_SHIPPING_FEE = 79;

export function getEnvOverrides() {
  const url = (process.env.SUPABASE_URL || "").replace(/\/+$/, "");
  const publishable = process.env.SUPABASE_PUBLISHABLE_KEY || process.env.SUPABASE_ANON_KEY || "";
  const secret = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || "";

  const overrides = {};
  if (url) overrides.url = url;
  if (publishable && !process.env.SUPABASE_PUBLISHABLE_KEY && !process.env.SUPABASE_PUBLISHABLE_KEYS) {
    overrides.publishableKeys = { default: publishable };
  }
  if (secret && !process.env.SUPABASE_SECRET_KEY && !process.env.SUPABASE_SECRET_KEYS) {
    overrides.secretKeys = { default: secret };
  }

  const { data: env, error } = resolveEnv(overrides);
  if (error) {
    const err = new Error(error.message);
    err.statusCode = 500;
    throw err;
  }

  return { env, overrides };
}

export function eventToRequest(event) {
  const headers = new Headers();
  for (const [k, v] of Object.entries(event?.headers || {})) {
    if (v !== undefined && v !== null) {
      headers.set(k, String(v));
    }
  }

  const method = (event?.httpMethod || "GET").toUpperCase();
  let url = event?.rawUrl;
  if (!url) {
    const host = headers.get("host") || "localhost";
    const proto = headers.get("x-forwarded-proto") || "https";
    const path = event?.path || "/";
    const qs = event?.queryStringParameters
      ? new URLSearchParams(event.queryStringParameters).toString()
      : "";
    url = `${proto}://${host}${path}${qs ? `?${qs}` : ""}`;
  }

  const hasBody = !["GET", "HEAD"].includes(method) && event?.body !== undefined && event?.body !== null;
  const body = hasBody
    ? event.isBase64Encoded
      ? Buffer.from(event.body, "base64")
      : String(event.body)
    : undefined;

  return new Request(url, { method, headers, body });
}

export function createPublicClient() {
  const { overrides } = getEnvOverrides();
  return createContextClient({ env: overrides });
}

export function createUserClient(token, keyName) {
  const { overrides } = getEnvOverrides();
  return createContextClient({
    auth: { token, keyName },
    env: overrides
  });
}

export function createPrivilegedClient() {
  const { overrides } = getEnvOverrides();
  return createAdminClient({ env: overrides });
}

/**
 * Verifies the incoming Bearer JWT via @supabase/server and ensures active admin membership.
 */
export async function requireAdmin(event) {
  const { env, overrides } = getEnvOverrides();
  const request = eventToRequest(event);

  const issuer = fromSupabaseUrl(env.url);
  const { data: auth, error: authError } = await verifyAuth(request, {
    auth: "user",
    audience: "authenticated",
    issuer,
    env: overrides
  });

  if (authError || !auth?.token || !auth?.userClaims?.id) {
    const err = new Error(authError?.message || "Invalid or missing authentication token.");
    err.statusCode = authError?.status || 401;
    throw err;
  }

  const supabase = createUserClient(auth.token, auth.keyName);

  const { data: profile, error: profileError } = await supabase
    .from("admin_profiles")
    .select("id, email, full_name, role, is_active")
    .eq("id", auth.userClaims.id)
    .eq("is_active", true)
    .in("role", ["admin", "editor"])
    .maybeSingle();

  if (profileError) {
    const err = new Error("Unable to verify administrator profile.");
    err.statusCode = 500;
    throw err;
  }

  if (!profile) {
    const err = new Error("Account is not authorised for admin access.");
    err.statusCode = 403;
    throw err;
  }

  return {
    user: auth.userClaims,
    claims: auth.jwtClaims,
    profile,
    token: auth.token,
    supabase
  };
}

/**
 * Verifies an authenticated customer's Bearer JWT via @supabase/server,
 * binds a user-scoped RLS client, and ensures a customer profile row exists.
 */
export async function requireCustomer(event) {
  const { env, overrides } = getEnvOverrides();
  const request = eventToRequest(event);

  const issuer = fromSupabaseUrl(env.url);
  const { data: auth, error: authError } = await verifyAuth(request, {
    auth: "user",
    audience: "authenticated",
    issuer,
    env: overrides
  });

  if (authError || !auth?.token || !auth?.userClaims?.id) {
    const err = new Error(authError?.message || "Please sign in to continue.");
    err.statusCode = authError?.status || 401;
    throw err;
  }

  // Keep the user-scoped client for normal customer operations.
  const supabase = createUserClient(auth.token, auth.keyName);

  // Use the privileged client only for the verified user's profile lookup.
  const profileClient = createPrivilegedClient();

  let { data: customer, error: custError } = await profileClient
    .from("customers")
    .select("id, auth_user_id, full_name, email, phone, default_address_id, created_at, updated_at")
    .eq("auth_user_id", auth.userClaims.id)
    .maybeSingle();

  if (custError) {
    console.error("Customer profile lookup failed:", custError.message);
    const err = new Error("Unable to load customer profile.");
    err.statusCode = 500;
    throw err;
  }

  if (custError) {
    const err = new Error("Unable to load customer profile.");
    err.statusCode = 500;
    throw err;
  }

  if (!customer) {
    const meta = auth.userClaims.userMetadata || {};
    const { data: created, error: insertErr } = await profileClient
      .from("customers")
      .upsert(
        {
          auth_user_id: auth.userClaims.id,
          full_name: sanitizeText(
            meta.full_name || auth.userClaims.email || "Premarash Customer",
            140
          ),
          email: sanitizeText(auth.userClaims.email || "", 180).toLowerCase(),
          phone: sanitizeText(meta.phone || "", 20) || null
        },
        { onConflict: "auth_user_id" }
      )
      .select("id, auth_user_id, full_name, email, phone, default_address_id, created_at, updated_at")
      .single();

    if (insertErr) {
      console.error("Customer profile initialization failed:", insertErr.message);
      const err = new Error("Unable to initialize customer profile.");
      err.statusCode = 500;
      throw err;
    }
    customer = created;
  }

  return {
    user: auth.userClaims,
    claims: auth.jwtClaims,
    customer,
    token: auth.token,
    supabase
  };
}

export function normalizeIndianPhone(raw) {
  const digits = String(raw || "").replace(/\D/g, "");
  const ten = digits.length === 12 && digits.startsWith("91")
    ? digits.slice(2)
    : digits.length === 11 && digits.startsWith("0")
      ? digits.slice(1)
      : digits;
  if (!/^[6-9][0-9]{9}$/.test(ten)) return null;
  return ten;
}

export function validateIndianPin(raw) {
  const pin = String(raw || "").trim();
  return /^[1-9][0-9]{5}$/.test(pin) ? pin : null;
}

export function calculateServerPricing(subtotal) {
  const cleanSubtotal = Math.max(0, Number(subtotal) || 0);
  const shipping_amount = cleanSubtotal > 0 && cleanSubtotal < FREE_SHIPPING_THRESHOLD
    ? STANDARD_SHIPPING_FEE
    : 0;
  const discount_amount = 0;
  const final_amount = Math.max(0, Number((cleanSubtotal + shipping_amount - discount_amount).toFixed(2)));
  return {
    subtotal: Number(cleanSubtotal.toFixed(2)),
    shipping_amount,
    discount_amount,
    final_amount
  };
}

/**
 * Generates dynamic NPCI UPI URI + QR PNG Data URL for the exact server-calculated amount.
 * Never fabricates a merchant UPI ID if PREMARASH_UPI_ID / PREMARASH_UPI_NAME are unset.
 */
export async function generateUpiPayment({ amount, orderNumber, note }) {
  const upiId = sanitizeText(process.env.PREMARASH_UPI_ID || "", 120);
  const merchantName = sanitizeText(process.env.PREMARASH_UPI_NAME || "", 120);

  if (!upiId || !merchantName || !upiId.includes("@") || upiId.includes("REPLACE") || upiId.includes("example")) {
    return {
      configured: false,
      reason: "Merchant UPI payment settings (PREMARASH_UPI_ID and PREMARASH_UPI_NAME) are not configured yet.",
      upi_uri: "",
      qr_data_url: "",
      merchant_name: merchantName || "PREMARASH",
      amount: Number((Number(amount) || 0).toFixed(2))
    };
  }

  const exactAmount = Number(amount || 0).toFixed(2);
  const cleanNote = sanitizeText(note || `PREMARASH Order ${orderNumber}`, 80);
  const params = new URLSearchParams({
    pa: upiId,
    pn: merchantName,
    am: exactAmount,
    cu: "INR",
    tr: orderNumber,
    tn: cleanNote
  });
  const upiUri = `upi://pay?${params.toString()}`;

  const qrDataUrl = await QRCode.toDataURL(upiUri, {
    width: 300,
    margin: 2,
    errorCorrectionLevel: "M",
    color: { dark: "#27372A", light: "#FAF8F1" }
  });

  return {
    configured: true,
    upi_uri: upiUri,
    qr_data_url: qrDataUrl,
    merchant_name: merchantName,
    upi_id: upiId,
    amount: Number(exactAmount)
  };
}

export function jsonResponse(statusCode, payload, extraHeaders = {}) {
  return {
    statusCode,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      ...extraHeaders
    },
    body: JSON.stringify(payload)
  };
}

export function sanitizeText(value, maxLen = 1000) {
  if (typeof value !== "string") return "";
  return value
    .replace(/[\u0000-\u001F\u007F]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLen);
}

export function sanitizeMultiline(value, maxLen = 2000) {
  if (typeof value !== "string") return "";
  return value
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .trim()
    .slice(0, maxLen);
}

export function slugify(text) {
  return sanitizeText(text, 120)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "");
}

export function parseBody(event) {
  if (!event?.body) return {};
  const raw = event.isBase64Encoded
    ? Buffer.from(event.body, "base64").toString("utf8")
    : event.body;
  return JSON.parse(raw);
}
