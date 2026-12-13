import {
  createPrivilegedClient,
  createPublicClient,
  createUserClient,
  getEnvOverrides,
  jsonResponse,
  normalizeIndianPhone,
  parseBody,
  requireCustomer,
  sanitizeText
} from "./_lib/supabase.mjs";
import { fromSupabaseUrl } from "@supabase/server";
import { verifyAuth } from "@supabase/server/core";

async function updateSupabasePassword(accessToken, newPassword) {
  const { env } = getEnvOverrides();
  const publishable = Object.values(env.publishableKeys || {})[0] || "";
  const res = await fetch(`${env.url}/auth/v1/user`, {
    method: "PUT",
    headers: {
      apikey: publishable,
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({ password: newPassword })
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.msg || data?.error_description || data?.error || "Unable to update password.");
  }
  return data;
}

export async function handler(event) {
  if (event.httpMethod === "GET") {
    try {
      const { user, customer } = await requireCustomer(event);
      return jsonResponse(200, { authenticated: true, user, customer });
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

  const action = sanitizeText(body.action || "", 40);
  const publicClient = createPublicClient();

  try {
    if (action === "signup") {
      const fullName = sanitizeText(body.full_name, 140);
      const email = sanitizeText(body.email, 180).toLowerCase();
      const phone = normalizeIndianPhone(body.phone);
      const password = typeof body.password === "string" ? body.password : "";
      const redirectTo = sanitizeText(body.redirect_to || "", 300);

      if (!fullName || fullName.length < 2) {
        return jsonResponse(400, { error: "Please enter your full name." });
      }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return jsonResponse(400, { error: "Please enter a valid email address." });
      }
      if (!phone) {
        return jsonResponse(400, { error: "Please enter a valid 10-digit Indian mobile number." });
      }
      if (password.length < 8) {
        return jsonResponse(400, { error: "Password must be at least 8 characters long." });
      }

      const { data, error } = await publicClient.auth.signUp({
        email,
        password,
        options: {
          data: { full_name: fullName, phone },
          ...(redirectTo ? { emailRedirectTo: redirectTo } : {})
        }
      });

      if (error) {
        return jsonResponse(400, { error: error.message });
      }

      const userId = data?.user?.id;
      let customer = null;
      if (userId) {
        if (data?.session?.access_token) {
          const userClient = createUserClient(data.session.access_token);
          const { data: row } = await userClient
            .from("customers")
            .upsert({ auth_user_id: userId, full_name: fullName, email, phone }, { onConflict: "auth_user_id" })
            .select("*")
            .single();
          customer = row;
        } else {
          // Email verification pending (no user JWT yet): provision customer row via privileged client
          const priv = createPrivilegedClient();
          const { data: row } = await priv
            .from("customers")
            .upsert({ auth_user_id: userId, full_name: fullName, email, phone }, { onConflict: "auth_user_id" })
            .select("*")
            .single();
          customer = row;
        }
      }

      if (!data?.session?.access_token) {
        return jsonResponse(201, {
          ok: true,
          requires_verification: true,
          message: "Account created! Please check your email inbox to verify your email address before signing in."
        });
      }

      return jsonResponse(201, {
        ok: true,
        requires_verification: false,
        access_token: data.session.access_token,
        refresh_token: data.session.refresh_token,
        expires_in: data.session.expires_in,
        user: data.user,
        customer
      });
    }

    if (action === "login") {
      const email = sanitizeText(body.email, 180).toLowerCase();
      const password = typeof body.password === "string" ? body.password : "";

      if (!email || !password) {
        return jsonResponse(400, { error: "Email and password are required." });
      }

      const { data, error } = await publicClient.auth.signInWithPassword({ email, password });
      if (error || !data?.session?.access_token) {
        return jsonResponse(401, { error: error?.message || "Invalid email or password." });
      }

      const userClient = createUserClient(data.session.access_token);
      let { data: customer } = await userClient
        .from("customers")
        .select("*")
        .eq("auth_user_id", data.user.id)
        .maybeSingle();

      if (!customer) {
        const meta = data.user.user_metadata || {};
        const { data: created } = await userClient
          .from("customers")
          .insert({
            auth_user_id: data.user.id,
            full_name: sanitizeText(meta.full_name || data.user.email || "Customer", 140),
            email: data.user.email,
            phone: sanitizeText(meta.phone || "", 20)
          })
          .select("*")
          .single();
        customer = created;
      }

      return jsonResponse(200, {
        ok: true,
        access_token: data.session.access_token,
        refresh_token: data.session.refresh_token,
        expires_in: data.session.expires_in,
        user: data.user,
        customer
      });
    }

    if (action === "refresh") {
      const refreshToken = typeof body.refresh_token === "string" ? body.refresh_token.trim() : "";
      if (!refreshToken) return jsonResponse(400, { error: "Refresh token is required." });

      const { data, error } = await publicClient.auth.refreshSession({ refresh_token: refreshToken });
      if (error || !data?.session?.access_token) {
        return jsonResponse(401, { error: "Session expired. Please sign in again." });
      }

      return jsonResponse(200, {
        ok: true,
        access_token: data.session.access_token,
        refresh_token: data.session.refresh_token,
        expires_in: data.session.expires_in,
        user: data.user
      });
    }

    if (action === "forgot-password") {
      const email = sanitizeText(body.email, 180).toLowerCase();
      const redirectTo = sanitizeText(body.redirect_to || "", 300);
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return jsonResponse(400, { error: "Please enter a valid email address." });
      }

      await publicClient.auth.resetPasswordForEmail(email, redirectTo ? { redirectTo } : undefined);
      return jsonResponse(200, {
        ok: true,
        message: "If an account exists for that email, a password reset link has been sent."
      });
    }

    if (action === "reset-password") {
      const accessToken = typeof body.access_token === "string" ? body.access_token.trim() : "";
      const newPassword = typeof body.new_password === "string" ? body.new_password : "";
      if (!accessToken) return jsonResponse(401, { error: "Recovery token is missing." });
      if (newPassword.length < 8) return jsonResponse(400, { error: "New password must be at least 8 characters." });

      const { env, overrides } = getEnvOverrides();
      const req = new Request("https://local.premarash/reset", {
        headers: { Authorization: `Bearer ${accessToken}` }
      });
      const { error: verifyErr } = await verifyAuth(req, {
        auth: "user",
        audience: "authenticated",
        issuer: fromSupabaseUrl(env.url),
        env: overrides
      });
      if (verifyErr) return jsonResponse(401, { error: "Password reset link is invalid or has expired." });

      await updateSupabasePassword(accessToken, newPassword);
      return jsonResponse(200, { ok: true, message: "Password updated successfully. You may now sign in." });
    }

    if (action === "change-password") {
      const ctx = await requireCustomer(event);
      const currentPassword = typeof body.current_password === "string" ? body.current_password : "";
      const newPassword = typeof body.new_password === "string" ? body.new_password : "";

      if (!currentPassword) return jsonResponse(400, { error: "Current password is required." });
      if (newPassword.length < 8) return jsonResponse(400, { error: "New password must be at least 8 characters." });

      const { error: checkErr } = await publicClient.auth.signInWithPassword({
        email: ctx.user.email,
        password: currentPassword
      });
      if (checkErr) return jsonResponse(401, { error: "Current password is incorrect." });

      await updateSupabasePassword(ctx.token, newPassword);
      return jsonResponse(200, { ok: true, message: "Password changed successfully." });
    }

    if (action === "logout") {
      return jsonResponse(200, { ok: true });
    }

    return jsonResponse(400, { error: "Unsupported authentication action." });
  } catch (err) {
    return jsonResponse(err.statusCode || 500, { error: err.message || "Authentication error." });
  }
}
