import {
  createPrivilegedClient,
  jsonResponse,
  parseBody,
  requireAdmin,
  sanitizeMultiline,
  sanitizeText
} from "./_lib/supabase.mjs";

const ALLOWED_ORDER_STATUSES = new Set([
  "placed",
  "confirmed",
  "processing",
  "packed",
  "shipped",
  "out_for_delivery",
  "delivered",
  "cancelled",
  "order_request"
]);

const ALLOWED_PAYMENT_STATUSES = new Set([
  "pending",
  "pending_verification",
  "paid",
  "failed",
  "refunded"
]);

export async function handler(event) {
  let adminContext;
  try {
    adminContext = await requireAdmin(event);
  } catch (err) {
    return jsonResponse(err.statusCode || 401, { error: err.message });
  }

  // const { user, profile, supabase } = adminContext;
  const { user, profile } = adminContext;
  const supabase = createPrivilegedClient();

  try {
    if (event.httpMethod === "GET") {
      const { data: orders, error } = await supabase
        .from("orders")
        .select("*, order_items(*), payments(*), order_audit_logs(*)")
        .order("created_at", { ascending: false });

      if (error) throw error;
      return jsonResponse(200, { orders: orders || [] });
    }

    if (event.httpMethod === "PATCH") {
      const body = parseBody(event);
      const orderId = sanitizeText(body.order_id || body.id, 64);
      const action = sanitizeText(body.action || "update_status", 40);
      const notes = sanitizeMultiline(body.notes || body.verification_notes || "", 1000);

      if (!orderId) return jsonResponse(400, { error: "Order ID is required." });

      const { data: existing, error: fetchErr } = await supabase
        .from("orders")
        .select("*, order_items(*), payments(*)")
        .eq("id", orderId)
        .maybeSingle();

      if (fetchErr) throw fetchErr;
      if (!existing) return jsonResponse(404, { error: "Order not found." });

      const nowIso = new Date().toISOString();

      if (action === "verify_payment") {
        if (existing.status === "cancelled") {
          return jsonResponse(400, { error: "Cannot mark a cancelled order as paid." });
        }

        const nextOrderStatus = existing.status === "placed" ? "confirmed" : existing.status;

        const { error: payErr } = await supabase
          .from("payments")
          .update({
            status: "paid",
            verified_by: user.id,
            verified_at: nowIso,
            verification_notes: notes || "Verified by admin."
          })
          .eq("order_id", orderId);
        if (payErr) throw payErr;

        const { data: updatedOrder, error: ordErr } = await supabase
          .from("orders")
          .update({ payment_status: "paid", status: nextOrderStatus })
          .eq("id", orderId)
          .select("*, order_items(*), payments(*), order_audit_logs(*)")
          .single();
        if (ordErr) throw ordErr;

        await supabase.from("order_audit_logs").insert({
          order_id: orderId,
          actor_id: user.id,
          actor_role: profile.role,
          actor_email: profile.email,
          action: "payment_verified",
          previous_value: { payment_status: existing.payment_status, status: existing.status },
          new_value: { payment_status: "paid", status: nextOrderStatus },
          notes: notes || "UPI payment verified manually by administrator."
        });

        return jsonResponse(200, { order: updatedOrder });
      }

      if (action === "reject_payment") {
        const { error: payErr } = await supabase
          .from("payments")
          .update({
            status: "failed",
            verified_by: user.id,
            verified_at: nowIso,
            verification_notes: notes || "Payment reference could not be verified."
          })
          .eq("order_id", orderId);
        if (payErr) throw payErr;

        const { data: updatedOrder, error: ordErr } = await supabase
          .from("orders")
          .update({ payment_status: "failed" })
          .eq("id", orderId)
          .select("*, order_items(*), payments(*), order_audit_logs(*)")
          .single();
        if (ordErr) throw ordErr;

        await supabase.from("order_audit_logs").insert({
          order_id: orderId,
          actor_id: user.id,
          actor_role: profile.role,
          actor_email: profile.email,
          action: "payment_rejected",
          previous_value: { payment_status: existing.payment_status },
          new_value: { payment_status: "failed" },
          notes: notes || "Payment claim rejected."
        });

        return jsonResponse(200, { order: updatedOrder });
      }

      // Generic status / refund update
      const nextStatus = body.status ? sanitizeText(body.status, 40) : existing.status;
      const nextPayStatus = body.payment_status ? sanitizeText(body.payment_status, 40) : existing.payment_status;

      if (!ALLOWED_ORDER_STATUSES.has(nextStatus)) {
        return jsonResponse(400, { error: "Invalid order status." });
      }
      if (!ALLOWED_PAYMENT_STATUSES.has(nextPayStatus)) {
        return jsonResponse(400, { error: "Invalid payment status." });
      }

      // Restore stock safely when transitioning to cancelled from an active status
      if (nextStatus === "cancelled" && existing.status !== "cancelled" && Array.isArray(existing.order_items)) {
        const priv = createPrivilegedClient();
        for (const item of existing.order_items) {
          if (!item.product_id) continue;
          const { data: prod } = await priv
            .from("products")
            .select("id, stock_quantity, stock_status")
            .eq("id", item.product_id)
            .maybeSingle();

          if (prod && prod.stock_quantity !== null) {
            const restored = Number(prod.stock_quantity) + Number(item.quantity || 0);
            await priv
              .from("products")
              .update({
                stock_quantity: restored,
                stock_status: restored > 3 ? "in_stock" : restored > 0 ? "low_stock" : "out_of_stock"
              })
              .eq("id", prod.id);
          }
        }
      }

      if (nextPayStatus !== existing.payment_status) {
        await supabase
          .from("payments")
          .update({ status: nextPayStatus, verification_notes: notes || undefined })
          .eq("order_id", orderId);
      }

      const { data: updatedOrder, error: ordErr } = await supabase
        .from("orders")
        .update({ status: nextStatus, payment_status: nextPayStatus })
        .eq("id", orderId)
        .select("*, order_items(*), payments(*), order_audit_logs(*)")
        .single();
      if (ordErr) throw ordErr;

      await supabase.from("order_audit_logs").insert({
        order_id: orderId,
        actor_id: user.id,
        actor_role: profile.role,
        actor_email: profile.email,
        action: "order_status_updated",
        previous_value: { status: existing.status, payment_status: existing.payment_status },
        new_value: { status: nextStatus, payment_status: nextPayStatus },
        notes: notes || `Order status updated to ${nextStatus}.`
      });

      return jsonResponse(200, { order: updatedOrder });
    }

    return jsonResponse(405, { error: "Method not allowed." });
  } catch (err) {
    return jsonResponse(err.statusCode || 500, { error: err.message || "Unable to manage order." });
  }
}
