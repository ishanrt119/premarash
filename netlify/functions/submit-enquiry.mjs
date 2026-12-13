import { jsonResponse, parseBody, sanitizeMultiline, sanitizeText, supabaseRest } from "./_lib/supabase.mjs";

// Basic in-memory burst guard per warm function instance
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
    const inserted = await supabaseRest("enquiries", {
      method: "POST",
      useServiceRole: true,
      headers: { Prefer: "return=representation" },
      body: {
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
      }
    });

    const record = Array.isArray(inserted) ? inserted[0] : inserted;

    // For cart order requests, also create a future-ready order_request entry
    let orderNumber = null;
    if (enquiryType === "order_request" && requestedProducts.length > 0) {
      const subtotal = requestedProducts.reduce((sum, item) => {
        return sum + (item.unit_price && item.unit_price > 0 ? item.unit_price * item.quantity : 0);
      }, 0);

      orderNumber = `PRM-${Date.now().toString().slice(-6)}`;
      const createdOrder = await supabaseRest("orders", {
        method: "POST",
        useServiceRole: true,
        headers: { Prefer: "return=representation" },
        body: {
          order_number: orderNumber,
          customer_name: name,
          customer_contact: contactInfo,
          status: "order_request",
          payment_status: "unpaid",
          subtotal,
          notes: message
        }
      });

      const orderRow = Array.isArray(createdOrder) ? createdOrder[0] : createdOrder;
      if (orderRow?.id) {
        await supabaseRest("order_items", {
          method: "POST",
          useServiceRole: true,
          body: requestedProducts.map((item) => ({
            order_id: orderRow.id,
            product_id: item.product_id || null,
            product_name: item.name,
            unit_price: item.unit_price,
            quantity: item.quantity,
            line_total: item.unit_price !== null ? item.unit_price * item.quantity : null
          }))
        });
      }
    }

    return jsonResponse(201, {
      ok: true,
      id: record?.id || null,
      order_number: orderNumber,
      created_at: record?.created_at || new Date().toISOString()
    });
  } catch (err) {
    return jsonResponse(err.statusCode || 500, {
      error: "Unable to save your enquiry right now.",
      detail: err.message
    });
  }
}

