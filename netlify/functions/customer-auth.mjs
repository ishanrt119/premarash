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

function validatePasswordStrength(password) {
  if (typeof password !== "string" || password.length < 8) {
    return "Password must be at least 8 characters long.";
  }
  if (!/[A-Z]/.test(password)) {
    return "Password must contain at least one uppercase letter.";
  }
  if (!/[a-z]/.test(password)) {
    return "Password must contain at least one lowercase letter.";
  }
  if (!/[0-9]/.test(password)) {
    return "Password must contain at least one number.";
  }
  if (!/[^A-Za-z0-9]/.test(password)) {
    return "Password must contain at least one special character (e.g. !@#$%^&*).";
  }
  return null;
}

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
      const rawPhone = sanitizeText(body.phone || "", 30);
      const password = typeof body.password === "string" ? body.password : "";
      const confirmPassword = typeof body.confirm_password === "string" ? body.confirm_password : "";

      if (!fullName || fullName.length < 2) {
        return jsonResponse(400, {
          error: "Please enter your full name (minimum 2 characters).",
          field: "full_name"
        });
      }
      if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return jsonResponse(400, {
          error: "Please enter a valid email address.",
          field: "email"
        });
      }

      let phone = "";
      if (rawPhone) {
        phone = normalizeIndianPhone(rawPhone) || "";
        if (!phone) {
          return jsonResponse(400, {
            error: "Please enter a valid 10-digit Indian mobile number.",
            field: "phone"
          });
        }
      }

      const pwdErr = validatePasswordStrength(password);
      if (pwdErr) {
        return jsonResponse(400, {
          error: pwdErr,
          field: "password"
        });
      }

      if (!confirmPassword) {
        return jsonResponse(400, {
          error: "Please confirm your password.",
          field: "confirm_password"
        });
      }
      if (confirmPassword !== password) {
        return jsonResponse(400, {
          error: "Passwords do not match.",
          field: "confirm_password"
        });
      }

      // Create customer directly with email_confirm: true so registration logs in immediately without email verification
      const adminClient = createPrivilegedClient();
      const { data: createdData, error: createError } = await adminClient.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
        user_metadata: { full_name: fullName, phone }
      });

      if (createError || !createdData?.user?.id) {
        const msg = String(createError?.message || "");
        if (/already.*(registered|exists)|duplicate|unique/i.test(msg) || createError?.status === 422) {
          return jsonResponse(409, {
            error: "An account with this email already exists. Please sign in instead.",
            field: "email"
          });
        }
        return jsonResponse(400, {
          error: msg || "Unable to create your account right now. Please try again."
        });
      }

      // Immediately establish authenticated session for the newly created user
      const { data: signInData, error: signInError } = await publicClient.auth.signInWithPassword({
        email,
        password
      });

      if (signInError || !signInData?.session?.access_token) {
        return jsonResponse(500, {
          error: "Account created, but automatic sign-in failed. Please sign in with your email and password."
        });
      }

      const { data: customer, error: customerError } = await adminClient
      .from("customers")
      .upsert(
        {
          auth_user_id: signInData.user.id,
          full_name: fullName,
          email,
          phone: phone || null
        },
        { onConflict: "auth_user_id" }
      )
      .select("*")
      .single();

    if (customerError || !customer) {
      console.error("Customer profile creation failed:", customerError);
      return jsonResponse(500, {
        error: "Your account was created, but your customer profile could not be created. Please sign in again."
      });
    }

      return jsonResponse(201, {
        ok: true,
        requires_verification: false,
        message: "Account created successfully! Welcome to PREMARASH.",
        access_token: signInData.session.access_token,
        refresh_token: signInData.session.refresh_token,
        expires_in: signInData.session.expires_in,
        user: signInData.user,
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

      const adminClient = createPrivilegedClient();

      let { data: customer, error: profileError } = await adminClient
        .from("customers")
        .select("*")
        .eq("auth_user_id", data.user.id)
        .maybeSingle();

      if (profileError) throw profileError;

      if (!customer) {
        const meta = data.user.user_metadata || {};

        const { data: created, error: createError } = await adminClient
          .from("customers")
          .upsert(
            {
              auth_user_id: data.user.id,
              full_name: sanitizeText(
                meta.full_name || data.user.email || "Customer",
                140
              ),
              email: data.user.email,
              phone: sanitizeText(meta.phone || "", 20) || null
            },
            { onConflict: "auth_user_id" }
          )
          .select("*")
          .single();

        if (createError) throw createError;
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
      const resetPwdErr = validatePasswordStrength(newPassword);
      if (resetPwdErr) return jsonResponse(400, { error: resetPwdErr, field: "new_password" });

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
      const chgPwdErr = validatePasswordStrength(newPassword);
      if (chgPwdErr) return jsonResponse(400, { error: chgPwdErr, field: "new_password" });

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
