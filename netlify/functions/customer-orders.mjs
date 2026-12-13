import {
  createPrivilegedClient,
  generateUpiPayment,
  jsonResponse,
  parseBody,
  requireCustomer,
  sanitizeText
} from "./_lib/supabase.mjs";

export async function handler(event) {
  let ctx;
  try {
    ctx = await requireCustomer(event);
  } catch (err) {
    return jsonResponse(err.statusCode || 401, { error: err.message });
  }

  const { user, supabase } = ctx;

  try {
    if (event.httpMethod === "GET") {
      const orderId = sanitizeText(event.queryStringParameters?.order_id || "", 64);

      if (orderId) {
        // User-scoped RLS ensures Customer A cannot read Customer B's order
        const { data: order, error } = await supabase
          .from("orders")
          .select("*, order_items(*), payments(*), order_audit_logs(*)")
          .eq("id", orderId)
          .eq("auth_user_id", user.id)
          .maybeSingle();

        if (error) throw error;
        if (!order) return jsonResponse(404, { error: "Order not found." });

        let paymentQr = null;
        if (["pending", "pending_verification", "failed"].includes(order.payment_status) && order.status !== "cancelled") {
          paymentQr = await generateUpiPayment({
            amount: order.final_amount || order.subtotal,
            orderNumber: order.order_number,
            note: `PREMARASH ${order.order_number}`
          });
        }

        return jsonResponse(200, { order, payment_qr: paymentQr });
      }

      const { data: orders, error } = await supabase
        .from("orders")
        .select("*, order_items(*), payments(*)")
        .eq("auth_user_id", user.id)
        .order("created_at", { ascending: false });

      if (error) throw error;
      return jsonResponse(200, { orders: orders || [] });
    }

    if (event.httpMethod === "POST") {
      // Customer submits UPI Transaction Reference / UTR -> sets status to pending_verification (NEVER paid)
      const body = parseBody(event);
      const orderId = sanitizeText(body.order_id, 64);
      const utrRaw = sanitizeText(body.utr_reference, 40).toUpperCase().replace(/\s+/g, "");

      if (!orderId) return jsonResponse(400, { error: "Order ID is required." });
      if (!/^[A-Z0-9]{8,35}$/.test(utrRaw)) {
        return jsonResponse(400, { error: "Please enter a valid UPI UTR / transaction reference (8–35 alphanumeric characters)." });
      }

      // Verify ownership via user-scoped RLS client
      const { data: order, error: orderErr } = await supabase
        .from("orders")
        .select("id, order_number, status, payment_status, final_amount")
        .eq("id", orderId)
        .eq("auth_user_id", user.id)
        .maybeSingle();

      if (orderErr) throw orderErr;
      if (!order) return jsonResponse(404, { error: "Order not found." });
      if (order.status === "cancelled") {
        return jsonResponse(400, { error: "Cannot submit payment reference for a cancelled order." });
      }
      if (order.payment_status === "paid") {
        return jsonResponse(400, { error: "Payment for this order is already verified." });
      }

      const adminClient = createPrivilegedClient();
      const nowIso = new Date().toISOString();

      // Check duplicate UTR across other orders
      const { data: dupPayment } = await adminClient
        .from("payments")
        .select("id, order_id")
        .eq("utr_reference", utrRaw)
        .neq("order_id", order.id)
        .neq("status", "failed")
        .maybeSingle();

      if (dupPayment) {
        return jsonResponse(409, { error: "This UTR reference has already been submitted for another order." });
      }

      const { error: payErr } = await adminClient
        .from("payments")
        .update({
          utr_reference: utrRaw,
          status: "pending_verification",
          submitted_at: nowIso
        })
        .eq("order_id", order.id);

      if (payErr) throw payErr;

      const { error: updOrderErr } = await adminClient
        .from("orders")
        .update({
          utr_reference: utrRaw,
          payment_status: "pending_verification"
        })
        .eq("id", order.id);

      if (updOrderErr) throw updOrderErr;

      await adminClient.from("order_audit_logs").insert({
        order_id: order.id,
        actor_id: user.id,
        actor_role: "customer",
        actor_email: user.email || "",
        action: "utr_submitted",
        previous_value: { payment_status: order.payment_status },
        new_value: { payment_status: "pending_verification", utr_reference: utrRaw },
        notes: "Customer submitted UPI transaction reference; awaiting admin verification."
      });

      return jsonResponse(200, {
        ok: true,
        order_id: order.id,
        order_number: order.order_number,
        payment_status: "pending_verification",
        utr_reference: utrRaw,
        message: "Payment reference submitted! Our team will verify your UPI transaction and confirm your order shortly."
      });
    }

    return jsonResponse(405, { error: "Method not allowed." });
  } catch (err) {
    return jsonResponse(err.statusCode || 500, { error: err.message || "Unable to process order request." });
  }
}
