/**
 * Shared server-side Supabase integration powered by @supabase/server and @supabase/supabase-js.
 *
 * Environment variables (server-side only):
 * - SUPABASE_URL
 * - SUPABASE_PUBLISHABLE_KEY (falls back to SUPABASE_ANON_KEY if legacy name is set)
 * - SUPABASE_SECRET_KEY (falls back to SUPABASE_SERVICE_ROLE_KEY if legacy name is set)
 * - SUPABASE_JWKS_URL (optional override; defaults to {SUPABASE_URL}/auth/v1/.well-known/jwks.json)
 */

import { fromSupabaseUrl } from "@supabase/server";
import {
  createAdminClient,
  createContextClient,
  resolveEnv,
  verifyAuth
} from "@supabase/server/core";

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

/**
 * Converts a Netlify Functions v1 event into a Web Standard Request for @supabase/server.
 */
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

/**
 * Publishable-key Supabase client (anonymous public role, enforces RLS).
 */
export function createPublicClient() {
  const { overrides } = getEnvOverrides();
  return createContextClient({ env: overrides });
}

/**
 * User-scoped Supabase client bound to a verified caller JWT (enforces RLS).
 */
export function createUserClient(token, keyName) {
  const { overrides } = getEnvOverrides();
  return createContextClient({
    auth: { token, keyName },
    env: overrides
  });
}

/**
 * Privileged secret-key Supabase client (bypasses RLS).
 * Use strictly where RLS does not allow public/user writes (e.g. creating order_request rows).
 */
export function createPrivilegedClient() {
  const { overrides } = getEnvOverrides();
  return createAdminClient({ env: overrides });
}

/**
 * Verifies the incoming Bearer JWT via @supabase/server (JWKS / asymmetric or HS256 JWK),
 * instantiates a user-scoped RLS client, and verifies active admin membership in admin_profiles.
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
