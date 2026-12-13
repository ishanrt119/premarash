import {
  calculateServerPricing,
  createPrivilegedClient,
  createPublicClient,
  generateUpiPayment,
  jsonResponse,
  normalizeIndianPhone,
  parseBody,
  requireCustomer,
  sanitizeMultiline,
  sanitizeText,
  validateIndianPin
} from "./_lib/supabase.mjs";

export async function handler(event) {
  if (event.httpMethod !== "POST") {
    return jsonResponse(405, { error: "Method not allowed." });
  }

  let ctx;
  try {
    ctx = await requireCustomer(event);
  } catch (err) {
    return jsonResponse(err.statusCode || 401, { error: err.message });
  }

  let body;
  try {
    body = parseBody(event);
  } catch {
    return jsonResponse(400, { error: "Invalid JSON payload." });
  }

  const rawItems = Array.isArray(body.items) ? body.items : [];
  if (rawItems.length === 0) {
    return jsonResponse(400, { error: "Your shopping bag is empty." });
  }

  // Validate customer & delivery details
  const cust = body.customer_details || {};
  const addr = body.delivery_address || {};

  const fullName = sanitizeText(cust.full_name || addr.full_name || ctx.customer.full_name, 140);
  const phone = normalizeIndianPhone(cust.phone || addr.phone || ctx.customer.phone);
  const email = sanitizeText(cust.email || ctx.user.email || ctx.customer.email, 180).toLowerCase();

  const houseFlat = sanitizeText(addr.house_flat, 180);
  const streetArea = sanitizeText(addr.street_area, 220);
  const landmark = sanitizeText(addr.landmark || "", 160);
  const city = sanitizeText(addr.city, 100);
  const state = sanitizeText(addr.state, 100);
  const pinCode = validateIndianPin(addr.pin_code);
  const instructions = sanitizeText(addr.delivery_instructions || "", 300);

  if (!fullName || fullName.length < 2) return jsonResponse(400, { error: "Full name is required." });
  if (!phone) return jsonResponse(400, { error: "Valid 10-digit Indian mobile number is required." });
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return jsonResponse(400, { error: "Valid email address is required." });
  if (!houseFlat || !streetArea || !city || !state) {
    return jsonResponse(400, { error: "Complete delivery address (house/flat, street, city, state) is required." });
  }
  if (!pinCode) {
    return jsonResponse(400, { error: "Please enter a valid 6-digit Indian PIN code." });
  }

  // Merge duplicate product lines safely & validate quantities
  const mergedMap = new Map();
  for (const row of rawItems.slice(0, 40)) {
    const productId = sanitizeText(String(row.product_id || ""), 64);
    const qty = parseInt(row.quantity, 10);
    const variant = sanitizeText(String(row.variant || ""), 80);
    if (!productId || Number.isNaN(qty) || qty <= 0 || qty > 99) {
      return jsonResponse(400, { error: "Invalid product or quantity in cart." });
    }
    const existing = mergedMap.get(productId);
    if (existing) existing.quantity = Math.min(99, existing.quantity + qty);
    else mergedMap.set(productId, { product_id: productId, quantity: qty, variant });
  }
  const normalizedItems = Array.from(mergedMap.values());

  try {
    // Pre-fetch current active database prices for server-side shipping calculation
    const publicClient = createPublicClient();
    const { data: dbProducts, error: prodErr } = await publicClient
      .from("products")
      .select("id, name, price, stock_status, stock_quantity, is_active")
      .in("id", normalizedItems.map((i) => i.product_id));

    if (prodErr) throw prodErr;

    const prodMap = new Map((dbProducts || []).map((p) => [p.id, p]));
    let rawSubtotal = 0;
    for (const item of normalizedItems) {
      const p = prodMap.get(item.product_id);
      if (!p || !p.is_active) {
        return jsonResponse(400, { error: "One or more selected products are no longer available." });
      }
      if (p.stock_status === "out_of_stock") {
        return jsonResponse(400, { error: `"${p.name}" is currently out of stock.` });
      }
      if (p.price === null || Number(p.price) <= 0) {
        return jsonResponse(400, { error: `"${p.name}" requires an enquiry and cannot be checked out directly.` });
      }
      if (p.stock_quantity !== null && p.stock_quantity < item.quantity) {
        return jsonResponse(409, {
          error: `Insufficient stock for "${p.name}". Only ${p.stock_quantity} unit(s) available.`
        });
      }
      rawSubtotal += Number(p.price) * item.quantity;
    }

    const pricing = calculateServerPricing(rawSubtotal);
    const idempotencyKey = sanitizeText(body.idempotency_key || "", 120) || null;
    const notes = sanitizeMultiline(body.notes || instructions || "", 600);

    const customerSnapshot = { full_name: fullName, phone, email };
    const shippingAddress = {
      full_name: fullName,
      phone,
      house_flat: houseFlat,
      street_area: streetArea,
      landmark,
      city,
      state,
      pin_code: pinCode,
      delivery_instructions: instructions
    };

    // Save delivery address to customer's account if requested (via user-scoped RLS client)
    if (body.save_address) {
      const { data: existingAddrs } = await ctx.supabase
        .from("customer_addresses")
        .select("id")
        .eq("auth_user_id", ctx.user.id);

      const isFirst = !existingAddrs || existingAddrs.length === 0;
      await ctx.supabase.from("customer_addresses").insert({
        customer_id: ctx.customer.id,
        auth_user_id: ctx.user.id,
        ...shippingAddress,
        is_default: isFirst
      });
    }

    // Execute atomic DB order creation + stock lock & decrement
    const adminClient = createPrivilegedClient();
    const { data: orderResult, error: rpcErr } = await adminClient.rpc("create_ecommerce_order", {
      p_auth_user_id: ctx.user.id,
      p_customer_id: ctx.customer.id,
      p_customer_snapshot: customerSnapshot,
      p_shipping_address: shippingAddress,
      p_items: normalizedItems,
      p_shipping_amount: pricing.shipping_amount,
      p_discount_amount: pricing.discount_amount,
      p_payment_method: "upi_qr",
      p_notes: notes,
      p_idempotency_key: idempotencyKey
    });

    if (rpcErr) {
      const status = rpcErr.message?.includes("available") || rpcErr.message?.includes("stock") ? 409 : 400;
      return jsonResponse(status, { error: rpcErr.message });
    }

    // Generate dynamic UPI QR strictly for the backend-calculated final_amount
    const paymentQr = await generateUpiPayment({
      amount: orderResult.final_amount,
      orderNumber: orderResult.order_number,
      note: `PREMARASH ${orderResult.order_number}`
    });

    if (paymentQr.configured && paymentQr.upi_uri) {
      await adminClient
        .from("payments")
        .update({ upi_uri: paymentQr.upi_uri })
        .eq("order_id", orderResult.order_id);
    }

    // Fetch full order + items via user-scoped RLS client to confirm ownership & return snapshot
    const { data: fullOrder } = await ctx.supabase
      .from("orders")
      .select("*, order_items(*)")
      .eq("id", orderResult.order_id)
      .single();

    return jsonResponse(201, {
      ok: true,
      order: fullOrder || orderResult,
      payment_qr: paymentQr
    });
  } catch (err) {
    return jsonResponse(err.statusCode || 500, {
      error: err.message || "Unable to create order."
    });
  }
}
