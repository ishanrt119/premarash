import { getEnvConfig, jsonResponse, parseBody, requireAdmin, sanitizeText, slugify } from "./_lib/supabase.mjs";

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

  try {
    await requireAdmin(event);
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
    const { url, serviceKey } = getEnvConfig();
    if (!serviceKey) {
      throw new Error("SUPABASE_SERVICE_ROLE_KEY is missing on the server.");
    }

    const uploadRes = await fetch(`${url}/storage/v1/object/product-images/${storagePath}`, {
      method: "POST",
      headers: {
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
        "Content-Type": mimeType,
        "x-upsert": "false"
      },
      body: buffer
    });

    if (!uploadRes.ok) {
      const errData = await uploadRes.text();
      return jsonResponse(uploadRes.status, { error: "Storage upload failed.", detail: errData });
    }

    const publicUrl = `${url}/storage/v1/object/public/product-images/${storagePath}`;
    return jsonResponse(201, { ok: true, path: storagePath, url: publicUrl });
  } catch (err) {
    return jsonResponse(500, { error: "Upload error.", detail: err.message });
  }
}

