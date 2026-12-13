import {
  jsonResponse,
  normalizeIndianPhone,
  parseBody,
  requireCustomer,
  sanitizeText,
  validateIndianPin
} from "./_lib/supabase.mjs";

function validateAddressInput(body) {
  const fullName = sanitizeText(body.full_name, 140);
  const phone = normalizeIndianPhone(body.phone);
  const houseFlat = sanitizeText(body.house_flat, 180);
  const streetArea = sanitizeText(body.street_area, 220);
  const landmark = sanitizeText(body.landmark || "", 160);
  const city = sanitizeText(body.city, 100);
  const state = sanitizeText(body.state, 100);
  const pinCode = validateIndianPin(body.pin_code);
  const instructions = sanitizeText(body.delivery_instructions || "", 300);

  if (!fullName || fullName.length < 2) throw Object.assign(new Error("Recipient full name is required."), { statusCode: 400 });
  if (!phone) throw Object.assign(new Error("Please enter a valid 10-digit Indian mobile number."), { statusCode: 400 });
  if (!houseFlat) throw Object.assign(new Error("House / flat number is required."), { statusCode: 400 });
  if (!streetArea) throw Object.assign(new Error("Street / area is required."), { statusCode: 400 });
  if (!city) throw Object.assign(new Error("City is required."), { statusCode: 400 });
  if (!state) throw Object.assign(new Error("State is required."), { statusCode: 400 });
  if (!pinCode) throw Object.assign(new Error("Please enter a valid 6-digit Indian PIN code."), { statusCode: 400 });

  return {
    full_name: fullName,
    phone,
    house_flat: houseFlat,
    street_area: streetArea,
    landmark,
    city,
    state,
    pin_code: pinCode,
    delivery_instructions: instructions,
    is_default: Boolean(body.is_default)
  };
}

export async function handler(event) {
  let ctx;
  try {
    ctx = await requireCustomer(event);
  } catch (err) {
    return jsonResponse(err.statusCode || 401, { error: err.message });
  }

  const { user, customer, supabase } = ctx;

  try {
    if (event.httpMethod === "GET") {
      const { data: addresses, error } = await supabase
        .from("customer_addresses")
        .select("*")
        .eq("auth_user_id", user.id)
        .order("is_default", { ascending: false })
        .order("created_at", { ascending: false });

      if (error) throw error;
      return jsonResponse(200, { profile: customer, addresses: addresses || [] });
    }

    if (event.httpMethod === "POST") {
      const body = parseBody(event);
      const addr = validateAddressInput(body);

      const { data: existingList } = await supabase
        .from("customer_addresses")
        .select("id")
        .eq("auth_user_id", user.id);

      const makeDefault = addr.is_default || !existingList || existingList.length === 0;
      if (makeDefault) {
        await supabase
          .from("customer_addresses")
          .update({ is_default: false })
          .eq("auth_user_id", user.id)
          .eq("is_default", true);
      }

      const { data: created, error } = await supabase
        .from("customer_addresses")
        .insert({
          customer_id: customer.id,
          auth_user_id: user.id,
          ...addr,
          is_default: makeDefault
        })
        .select("*")
        .single();

      if (error) throw error;

      if (makeDefault && created?.id) {
        await supabase
          .from("customers")
          .update({ default_address_id: created.id })
          .eq("auth_user_id", user.id);
      }

      return jsonResponse(201, { address: created });
    }

    if (event.httpMethod === "PATCH") {
      const body = parseBody(event);

      if (body.resource === "profile") {
        const fullName = sanitizeText(body.full_name, 140);
        const phone = normalizeIndianPhone(body.phone);
        if (!fullName || fullName.length < 2) {
          return jsonResponse(400, { error: "Please enter a valid full name." });
        }
        if (!phone) {
          return jsonResponse(400, { error: "Please enter a valid 10-digit Indian mobile number." });
        }

        const { data: updatedProfile, error } = await supabase
          .from("customers")
          .update({ full_name: fullName, phone })
          .eq("auth_user_id", user.id)
          .select("*")
          .single();

        if (error) throw error;
        return jsonResponse(200, { profile: updatedProfile });
      }

      // Address update or default toggle
      const addressId = sanitizeText(body.address_id || body.id, 64);
      if (!addressId) return jsonResponse(400, { error: "Address ID is required." });

      if (body.set_default_only) {
        await supabase
          .from("customer_addresses")
          .update({ is_default: false })
          .eq("auth_user_id", user.id)
          .eq("is_default", true);

        const { data: updatedAddr, error } = await supabase
          .from("customer_addresses")
          .update({ is_default: true })
          .eq("id", addressId)
          .eq("auth_user_id", user.id)
          .select("*")
          .single();

        if (error) throw error;
        await supabase
          .from("customers")
          .update({ default_address_id: addressId })
          .eq("auth_user_id", user.id);

        return jsonResponse(200, { address: updatedAddr });
      }

      const addr = validateAddressInput(body);
      if (addr.is_default) {
        await supabase
          .from("customer_addresses")
          .update({ is_default: false })
          .eq("auth_user_id", user.id)
          .eq("is_default", true);
      }

      const { data: updatedAddr, error } = await supabase
        .from("customer_addresses")
        .update(addr)
        .eq("id", addressId)
        .eq("auth_user_id", user.id)
        .select("*")
        .single();

      if (error) throw error;
      return jsonResponse(200, { address: updatedAddr });
    }

    if (event.httpMethod === "DELETE") {
      const addressId = sanitizeText(event.queryStringParameters?.address_id || "", 64);
      if (!addressId) return jsonResponse(400, { error: "Address ID is required." });

      const { error } = await supabase
        .from("customer_addresses")
        .delete()
        .eq("id", addressId)
        .eq("auth_user_id", user.id);

      if (error) throw error;
      return jsonResponse(200, { ok: true, deleted_id: addressId });
    }

    return jsonResponse(405, { error: "Method not allowed." });
  } catch (err) {
    return jsonResponse(err.statusCode || 500, { error: err.message || "Account operation failed." });
  }
}
