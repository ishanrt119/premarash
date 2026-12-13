/**
 * Shared server-side Supabase REST, Auth, and Storage utilities for Netlify Functions.
 * All credentials come strictly from Netlify environment variables.
 */

export function getEnvConfig() {
  const url = (process.env.SUPABASE_URL || "").replace(/\/+$/, "");
  const anonKey = process.env.SUPABASE_ANON_KEY || "";
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || "";

  if (!url || !anonKey) {
    throw new Error("Supabase environment variables (SUPABASE_URL, SUPABASE_ANON_KEY) are not configured.");
  }

  return { url, anonKey, serviceKey };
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
  if (!event.body) return {};
  const raw = event.isBase64Encoded
    ? Buffer.from(event.body, "base64").toString("utf8")
    : event.body;
  return JSON.parse(raw);
}

export async function supabaseRest(path, { method = "GET", body, useServiceRole = false, headers = {} } = {}) {
  const { url, anonKey, serviceKey } = getEnvConfig();
  const apiKey = useServiceRole ? serviceKey : anonKey;

  if (useServiceRole && !serviceKey) {
    throw new Error("SUPABASE_SERVICE_ROLE_KEY is missing on the server.");
  }

  const reqHeaders = {
    apikey: apiKey,
    Authorization: `Bearer ${apiKey}`,
    "Content-Type": "application/json",
    ...headers
  };

  const res = await fetch(`${url}/rest/v1/${path}`, {
    method,
    headers: reqHeaders,
    body: body !== undefined ? JSON.stringify(body) : undefined
  });

  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { raw: text };
  }

  if (!res.ok) {
    const errMsg = data?.message || data?.error_description || data?.error || `Supabase error (${res.status})`;
    const err = new Error(errMsg);
    err.statusCode = res.status;
    err.details = data;
    throw err;
  }

  return data;
}

export async function requireAdmin(event) {
  const authHeader = event.headers?.authorization || event.headers?.Authorization || "";
  const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";

  if (!token) {
    const err = new Error("Authentication required.");
    err.statusCode = 401;
    throw err;
  }

  const { url, anonKey } = getEnvConfig();
  const userRes = await fetch(`${url}/auth/v1/user`, {
    headers: {
      apikey: anonKey,
      Authorization: `Bearer ${token}`
    }
  });

  if (!userRes.ok) {
    const err = new Error("Invalid or expired admin session.");
    err.statusCode = 401;
    throw err;
  }

  const user = await userRes.json();
  const profiles = await supabaseRest(
    `admin_profiles?id=eq.${encodeURIComponent(user.id)}&is_active=eq.true&select=id,email,full_name,role`,
    { useServiceRole: true }
  );

  if (!Array.isArray(profiles) || profiles.length === 0) {
    const err = new Error("Account is not authorised for admin access.");
    err.statusCode = 403;
    throw err;
  }

  return { user, profile: profiles[0], token };
}

