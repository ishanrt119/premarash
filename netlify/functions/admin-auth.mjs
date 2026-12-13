import { getEnvConfig, jsonResponse, parseBody, requireAdmin, sanitizeText, supabaseRest } from "./_lib/supabase.mjs";

export async function handler(event) {
  if (event.httpMethod === "GET") {
    try {
      const { profile } = await requireAdmin(event);
      return jsonResponse(200, { authenticated: true, admin: profile });
    } catch (err) {
      return jsonResponse(err.statusCode || 401, { authenticated: false, error: err.message });
    }
  }

  if (event.httpMethod !== "POST") {
    return jsonResponse(405, { error: "Method not allowed." });
  }

  let body;
  try {
    body = parseBody(event);
  } catch {
    return jsonResponse(400, { error: "Invalid JSON body." });
  }

  const email = sanitizeText(body.email, 160).toLowerCase();
  const password = typeof body.password === "string" ? body.password : "";

  if (!email || !password) {
    return jsonResponse(400, { error: "Email and password are required." });
  }

  try {
    const { url, anonKey } = getEnvConfig();
    const authRes = await fetch(`${url}/auth/v1/token?grant_type=password`, {
      method: "POST",
      headers: {
        apikey: anonKey,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ email, password })
    });

    const authData = await authRes.json();
    if (!authRes.ok || !authData.access_token || !authData.user?.id) {
      return jsonResponse(401, { error: authData?.error_description || authData?.msg || "Invalid email or password." });
    }

    const profiles = await supabaseRest(
      `admin_profiles?id=eq.${encodeURIComponent(authData.user.id)}&is_active=eq.true&select=id,email,full_name,role`,
      { useServiceRole: true }
    );

    if (!Array.isArray(profiles) || profiles.length === 0) {
      return jsonResponse(403, { error: "This user does not have active admin permissions." });
    }

    return jsonResponse(200, {
      access_token: authData.access_token,
      expires_in: authData.expires_in,
      admin: profiles[0]
    });
  } catch (err) {
    return jsonResponse(500, { error: "Authentication service error.", detail: err.message });
  }
}

