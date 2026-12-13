import { createPublicClient, jsonResponse } from "./_lib/supabase.mjs";

export async function handler(event) {
  if (event.httpMethod !== "GET") {
    return jsonResponse(405, { error: "Method not allowed." });
  }

  try {
    const supabase = createPublicClient();

    const [catRes, occRes, prodRes] = await Promise.all([
      supabase
        .from("categories")
        .select("id, name, slug, description, sort_order")
        .order("sort_order", { ascending: true }),
      supabase
        .from("occasions")
        .select("id, name, slug, subtitle, sort_order")
        .order("sort_order", { ascending: true }),
      supabase
        .from("products")
        .select(
          "id, name, slug, description, category_id, subcategory, price, original_price, images, featured_image, occasion_tags, recipient_tags, stock_status, stock_quantity, is_featured, is_bestseller, is_new_arrival, created_at, updated_at, categories(id, name, slug)"
        )
        .eq("is_active", true)
        .order("is_featured", { ascending: false })
        .order("created_at", { ascending: false })
    ]);

    if (catRes.error) throw catRes.error;
    if (occRes.error) throw occRes.error;
    if (prodRes.error) throw prodRes.error;

    return jsonResponse(
      200,
      {
        categories: catRes.data || [],
        occasions: occRes.data || [],
        products: (prodRes.data || []).map((p) => ({
          id: p.id,
          name: p.name,
          slug: p.slug,
          description: p.description,
          category_id: p.category_id,
          category_name: p.categories?.name || "",
          category_slug: p.categories?.slug || "",
          subcategory: p.subcategory || "",
          price: p.price !== null && p.price !== undefined ? Number(p.price) : null,
          original_price: p.original_price !== null && p.original_price !== undefined ? Number(p.original_price) : null,
          images: Array.isArray(p.images) ? p.images : [],
          featured_image: p.featured_image || (Array.isArray(p.images) ? p.images[0] : "") || "",
          occasion_tags: Array.isArray(p.occasion_tags) ? p.occasion_tags : [],
          recipient_tags: Array.isArray(p.recipient_tags) ? p.recipient_tags : [],
          stock_status: p.stock_status || "in_stock",
          stock_quantity: p.stock_quantity !== null && p.stock_quantity !== undefined ? Number(p.stock_quantity) : null,
          is_featured: Boolean(p.is_featured),
          is_bestseller: Boolean(p.is_bestseller),
          is_new_arrival: Boolean(p.is_new_arrival),
          created_at: p.created_at,
          updated_at: p.updated_at
        }))
      },
      { "Cache-Control": "public, max-age=20, stale-while-revalidate=40" }
    );
  } catch (err) {
    return jsonResponse(err.statusCode || 500, {
      error: "Unable to load catalogue from database.",
      detail: err.message
    });
  }
}
