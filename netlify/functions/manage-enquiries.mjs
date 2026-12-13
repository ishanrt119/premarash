import {
  jsonResponse,
  parseBody,
  requireAdmin,
  sanitizeMultiline,
  sanitizeText
} from "./_lib/supabase.mjs";

export async function handler(event) {
  let adminContext;
  try {
    adminContext = await requireAdmin(event);
  } catch (err) {
    return jsonResponse(err.statusCode || 401, { error: err.message });
  }

  // User-scoped RLS client bound to verified admin JWT (enforces Postgres public.is_admin() RLS).
  const { supabase } = adminContext;

  try {
    if (event.httpMethod === "GET") {
      const { data: enquiries, error } = await supabase
        .from("enquiries")
        .select("*")
        .order("created_at", { ascending: false });
      if (error) throw error;
      return jsonResponse(200, { enquiries: enquiries || [] });
    }

    if (event.httpMethod === "PATCH") {
      const body = parseBody(event);
      const id = sanitizeText(body.id, 64);
      if (!id) return jsonResponse(400, { error: "Enquiry ID is required." });

      const updates = {};
      const allowedStatuses = new Set(["pending", "contacted", "completed"]);
      if (body.status !== undefined) {
        if (!allowedStatuses.has(body.status)) {
          return jsonResponse(400, { error: "Invalid enquiry status." });
        }
        updates.status = body.status;
      }

      if (body.admin_notes !== undefined) {
        updates.admin_notes = sanitizeMultiline(body.admin_notes, 1500);
      }

      const { data: enquiry, error } = await supabase
        .from("enquiries")
        .update(updates)
        .eq("id", id)
        .select("*")
        .single();
      if (error) throw error;

      return jsonResponse(200, { enquiry });
    }

    return jsonResponse(405, { error: "Method not allowed." });
  } catch (err) {
    return jsonResponse(err.statusCode || 500, { error: err.message });
  }
}
