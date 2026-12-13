import {
  createPrivilegedClient,
  createPublicClient,
  jsonResponse,
  parseBody,
  sanitizeMultiline,
  sanitizeText
} from "./_lib/supabase.mjs";

const rateWindow = new Map();

function checkRateLimit(ip) {
  const now = Date.now();
  const windowMs = 60_000;
  const maxRequests = 8;
  const recent = (rateWindow.get(ip) || []).filter((ts) => now - ts < windowMs);
  if (recent.length >= maxRequests) return false;
  recent.push(now);
  rateWindow.set(ip, recent);
  return true;
}

export async function handler(event) {
  if (event.httpMethod !== "POST") {
    return jsonResponse(405, { error: "Method not allowed." });
  }

  const clientIp =
    event.headers?.["x-nf-client-connection-ip"] ||
    event.headers?.["x-forwarded-for"]?.split(",")[0]?.trim() ||
    "unknown";

  if (!checkRateLimit(clientIp)) {
    return jsonResponse(429, { error: "Too many submissions. Please wait a minute and try again." });
  }

  let payload;
  try {
    payload = parseBody(event);
  } catch {
    return jsonResponse(400, { error: "Invalid JSON request body." });
  }

  // Honeypot spam trap
  if (payload.website && String(payload.website).trim() !== "") {
    return jsonResponse(200, { ok: true, id: "accepted" });
  }

  const allowedTypes = new Set(["custom_gift", "product_enquiry", "order_request"]);
  const enquiryType = allowedTypes.has(payload.enquiry_type) ? payload.enquiry_type : "custom_gift";

  const name = sanitizeText(payload.name, 140);
  const contactInfo = sanitizeText(payload.contact_info || payload.contact, 180);
  const occasion = sanitizeText(payload.occasion || "", 120);
  const productInterest = sanitizeText(payload.product_interest || "", 180);
  const quantity = sanitizeText(String(payload.quantity ?? ""), 80);
  const budget = sanitizeText(payload.budget || "", 120);
  const message = sanitizeMultiline(payload.message || "", 2000);

  if (!name || name.length < 2) {
    return jsonResponse(400, { error: "Please provide your name (at least 2 characters)." });
  }
  if (!contactInfo || contactInfo.length < 5) {
    return jsonResponse(400, { error: "Please provide a valid email address or phone number." });
  }
  if (enquiryType === "custom_gift" && (!message || message.length < 6)) {
    return jsonResponse(400, { error: "Please include a short message about your gifting requirements." });
  }

  const requestedProducts = Array.isArray(payload.requested_products)
    ? payload.requested_products.slice(0, 40).map((item) => ({
        product_id: sanitizeText(String(item.product_id || ""), 64) || null,
        name: sanitizeText(String(item.name || ""), 160),
        category: sanitizeText(String(item.category || ""), 80),
        quantity: Math.max(1, Math.min(999, parseInt(item.quantity, 10) || 1)),
        unit_price: item.unit_price !== null && item.unit_price !== undefined ? Number(item.unit_price) : null
      }))
    : [];

  try {
    // Public enquiry insert respects RLS policy ("Public can submit enquiries" with status = 'pending', no public SELECT).
    const publicSupabase = createPublicClient();
    const { error: enquiryError } = await publicSupabase.from("enquiries").insert({
      enquiry_type: enquiryType,
      name,
      contact_info: contactInfo,
      occasion,
      product_interest: productInterest,
      requested_products: requestedProducts,
      quantity,
      budget,
      message,
      status: "pending"
    });

    if (enquiryError) throw enquiryError;

    // Order requests write to admin-only orders/order_items tables via privileged secret-key client.
    let orderNumber = null;
    if (enquiryType === "order_request" && requestedProducts.length > 0) {
      const adminSupabase = createPrivilegedClient();
      const subtotal = requestedProducts.reduce((sum, item) => {
        return sum + (item.unit_price && item.unit_price > 0 ? item.unit_price * item.quantity : 0);
      }, 0);

      orderNumber = `PRM-${Date.now().toString().slice(-6)}`;
      const { data: orderRow, error: orderError } = await adminSupabase
        .from("orders")
        .insert({
          order_number: orderNumber,
          customer_name: name,
          customer_contact: contactInfo,
          status: "order_request",
          payment_status: "unpaid",
          subtotal,
          notes: message
        })
        .select("id")
        .single();

      if (orderError) throw orderError;

      if (orderRow?.id) {
        const { error: itemsError } = await adminSupabase.from("order_items").insert(
          requestedProducts.map((item) => ({
            order_id: orderRow.id,
            product_id: item.product_id || null,
            product_name: item.name,
            unit_price: item.unit_price,
            quantity: item.quantity,
            line_total: item.unit_price !== null ? item.unit_price * item.quantity : null
          }))
        );
        if (itemsError) throw itemsError;
      }
    }

    return jsonResponse(201, {
      ok: true,
      order_number: orderNumber,
      created_at: new Date().toISOString()
    });
  } catch (err) {
    return jsonResponse(err.statusCode || 500, {
      error: "Unable to save your enquiry right now.",
      detail: err.message
    });
  }
}
