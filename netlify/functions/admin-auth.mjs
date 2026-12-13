import {
  createPublicClient,
  createUserClient,
  jsonResponse,
  parseBody,
  requireAdmin,
  sanitizeText
} from "./_lib/supabase.mjs";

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
    const publicClient = createPublicClient();
    const { data: authData, error: authError } = await publicClient.auth.signInWithPassword({
      email,
      password
    });

    if (authError || !authData?.session?.access_token || !authData?.user?.id) {
      return jsonResponse(401, { error: authError?.message || "Invalid email or password." });
    }

    // Verify admin status using a user-scoped RLS client (Admins read own profile policy).
    const userClient = createUserClient(authData.session.access_token);
    const { data: profile, error: profileError } = await userClient
      .from("admin_profiles")
      .select("id, email, full_name, role, is_active")
      .eq("id", authData.user.id)
      .eq("is_active", true)
      .in("role", ["admin", "editor"])
      .maybeSingle();

    if (profileError) {
      return jsonResponse(500, { error: "Unable to verify admin profile." });
    }

    if (!profile) {
      return jsonResponse(403, { error: "This user does not have active admin permissions." });
    }

    return jsonResponse(200, {
      access_token: authData.session.access_token,
      expires_in: authData.session.expires_in,
      admin: profile
    });
  } catch (err) {
    return jsonResponse(500, { error: "Authentication service error.", detail: err.message });
  }
}
