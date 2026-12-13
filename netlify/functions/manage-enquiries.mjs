import { jsonResponse, parseBody, requireAdmin, sanitizeMultiline, sanitizeText, supabaseRest } from "./_lib/supabase.mjs";

export async function handler(event) {
  try {
    await requireAdmin(event);
  } catch (err) {
    return jsonResponse(err.statusCode || 401, { error: err.message });
  }

  try {
    if (event.httpMethod === "GET") {
      const enquiries = await supabaseRest("enquiries?select=*&order=created_at.desc", {
        useServiceRole: true
      });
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

      const updated = await supabaseRest(`enquiries?id=eq.${encodeURIComponent(id)}`, {
        method: "PATCH",
        useServiceRole: true,
        headers: { Prefer: "return=representation" },
        body: updates
      });

      return jsonResponse(200, { enquiry: Array.isArray(updated) ? updated[0] : updated });
    }

    return jsonResponse(405, { error: "Method not allowed." });
  } catch (err) {
    return jsonResponse(err.statusCode || 500, { error: err.message });
  }
}

