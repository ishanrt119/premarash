import { jsonResponse, parseBody, requireAdmin, sanitizeMultiline, sanitizeText, slugify, supabaseRest } from "./_lib/supabase.mjs";

function validateProductPayload(body, isUpdate = false) {
  const out = {};

  if (!isUpdate || body.name !== undefined) {
    const name = sanitizeText(body.name, 160);
    if (!name) throw Object.assign(new Error("Product name is required."), { statusCode: 400 });
    out.name = name;
    out.slug = sanitizeText(body.slug, 160) || `${slugify(name)}-${Date.now().toString(36).slice(-4)}`;
  }

  if (body.description !== undefined) {
    out.description = sanitizeMultiline(body.description, 2500);
  }

  if (!isUpdate || body.category_id !== undefined) {
    const catId = sanitizeText(body.category_id, 64);
    if (!catId) throw Object.assign(new Error("Category is required."), { statusCode: 400 });
    out.category_id = catId;
  }

  if (body.subcategory !== undefined) {
    out.subcategory = sanitizeText(body.subcategory, 100);
  }

  if (body.price !== undefined) {
    if (body.price === "" || body.price === null) {
      out.price = null;
    } else {
      const num = Number(body.price);
      if (Number.isNaN(num) || num < 0) throw Object.assign(new Error("Price must be zero or positive."), { statusCode: 400 });
      out.price = num;
    }
  }

  if (body.original_price !== undefined) {
    if (body.original_price === "" || body.original_price === null) {
      out.original_price = null;
    } else {
      const orig = Number(body.original_price);
      if (Number.isNaN(orig) || orig < 0) throw Object.assign(new Error("Original price must be zero or positive."), { statusCode: 400 });
      out.original_price = orig;
    }
  }

  if (body.images !== undefined) {
    const imgs = Array.isArray(body.images)
      ? body.images.map((u) => sanitizeText(String(u), 800)).filter(Boolean)
      : [];
    out.images = imgs;
    out.featured_image = sanitizeText(body.featured_image, 800) || imgs[0] || "";
  } else if (body.featured_image !== undefined) {
    out.featured_image = sanitizeText(body.featured_image, 800);
  }

  if (body.occasion_tags !== undefined) {
    out.occasion_tags = Array.isArray(body.occasion_tags)
      ? body.occasion_tags.map((t) => sanitizeText(String(t), 80)).filter(Boolean)
      : [];
  }

  if (body.recipient_tags !== undefined) {
    out.recipient_tags = Array.isArray(body.recipient_tags)
      ? body.recipient_tags.map((t) => sanitizeText(String(t), 80)).filter(Boolean)
      : [];
  }

  const allowedStock = new Set(["in_stock", "low_stock", "out_of_stock", "made_to_order"]);
  if (body.stock_status !== undefined && allowedStock.has(body.stock_status)) {
    out.stock_status = body.stock_status;
  }

  if (body.is_featured !== undefined) out.is_featured = Boolean(body.is_featured);
  if (body.is_bestseller !== undefined) out.is_bestseller = Boolean(body.is_bestseller);
  if (body.is_new_arrival !== undefined) out.is_new_arrival = Boolean(body.is_new_arrival);
  if (body.is_active !== undefined) out.is_active = Boolean(body.is_active);

  return out;
}

export async function handler(event) {
  try {
    await requireAdmin(event);
  } catch (err) {
    return jsonResponse(err.statusCode || 401, { error: err.message });
  }

  try {
    if (event.httpMethod === "GET") {
      const [categories, occasions, products] = await Promise.all([
        supabaseRest("categories?select=id,name,slug&order=sort_order.asc", { useServiceRole: true }),
        supabaseRest("occasions?select=id,name,slug&order=sort_order.asc", { useServiceRole: true }),
        supabaseRest(
          "products?select=*,categories(id,name,slug)&order=created_at.desc",
          { useServiceRole: true }
        )
      ]);
      return jsonResponse(200, { categories, occasions, products });
    }

    if (event.httpMethod === "POST") {
      const body = parseBody(event);
      const record = validateProductPayload(body, false);
      const inserted = await supabaseRest("products", {
        method: "POST",
        useServiceRole: true,
        headers: { Prefer: "return=representation" },
        body: record
      });
      return jsonResponse(201, { product: Array.isArray(inserted) ? inserted[0] : inserted });
    }

    if (event.httpMethod === "PATCH") {
      const body = parseBody(event);
      const id = sanitizeText(body.id, 64);
      if (!id) return jsonResponse(400, { error: "Product ID is required for update." });

      const updates = validateProductPayload(body, true);
      const updated = await supabaseRest(`products?id=eq.${encodeURIComponent(id)}`, {
        method: "PATCH",
        useServiceRole: true,
        headers: { Prefer: "return=representation" },
        body: updates
      });
      return jsonResponse(200, { product: Array.isArray(updated) ? updated[0] : updated });
    }

    if (event.httpMethod === "DELETE") {
      const id = sanitizeText(event.queryStringParameters?.id || "", 64);
      if (!id) return jsonResponse(400, { error: "Product ID query parameter is required." });

      await supabaseRest(`products?id=eq.${encodeURIComponent(id)}`, {
        method: "DELETE",
        useServiceRole: true
      });
      return jsonResponse(200, { ok: true, deleted_id: id });
    }

    return jsonResponse(405, { error: "Method not allowed." });
  } catch (err) {
    return jsonResponse(err.statusCode || 500, { error: err.message });
  }
}

