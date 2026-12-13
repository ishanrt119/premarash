import {
  jsonResponse,
  parseBody,
  requireAdmin,
  sanitizeText,
  slugify
} from "./_lib/supabase.mjs";

const ALLOWED_MIME = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp"
};
const MAX_BYTES = 5 * 1024 * 1024; // 5 MB

export async function handler(event) {
  if (event.httpMethod !== "POST") {
    return jsonResponse(405, { error: "Method not allowed." });
  }

  let adminContext;
  try {
    adminContext = await requireAdmin(event);
  } catch (err) {
    return jsonResponse(err.statusCode || 401, { error: err.message });
  }

  let body;
  try {
    body = parseBody(event);
  } catch {
    return jsonResponse(400, { error: "Invalid JSON payload." });
  }

  const mimeType = sanitizeText(body.mimeType, 60).toLowerCase();
  const ext = ALLOWED_MIME[mimeType];
  if (!ext) {
    return jsonResponse(400, { error: "Unsupported image format. Allowed: JPEG, PNG, WebP." });
  }

  const rawBase64 = typeof body.base64 === "string"
    ? body.base64.replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, "")
    : "";

  if (!rawBase64) {
    return jsonResponse(400, { error: "Image data is required." });
  }

  const buffer = Buffer.from(rawBase64, "base64");
  if (buffer.length === 0 || buffer.length > MAX_BYTES) {
    return jsonResponse(400, { error: "Image must be under 5 MB." });
  }

  const folderSlug = ["jewellery", "gift-hampers", "candles"].includes(body.categorySlug)
    ? body.categorySlug
    : "general";

  const baseName = slugify((body.filename || "product").replace(/\.[^.]+$/, "")) || "product";
  const storagePath = `products/${folderSlug}/${Date.now()}-${baseName}.${ext}`;

  try {
    // User-scoped client enforces Storage RLS ("Admins can upload product images").
    const { supabase } = adminContext;
    const { error: uploadError } = await supabase.storage
      .from("product-images")
      .upload(storagePath, buffer, {
        contentType: mimeType,
        upsert: false
      });

    if (uploadError) {
      return jsonResponse(400, { error: "Storage upload failed.", detail: uploadError.message });
    }

    const { data: pub } = supabase.storage.from("product-images").getPublicUrl(storagePath);
    return jsonResponse(201, {
      ok: true,
      path: storagePath,
      url: pub?.publicUrl || ""
    });
  } catch (err) {
    return jsonResponse(500, { error: "Upload error.", detail: err.message });
  }
}
