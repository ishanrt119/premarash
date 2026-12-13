import { jsonResponse, supabaseRest } from "./_lib/supabase.mjs";

export async function handler(event) {
  if (event.httpMethod !== "GET") {
    return jsonResponse(405, { error: "Method not allowed." });
  }

  try {
    const [categories, occasions, products] = await Promise.all([
      supabaseRest("categories?select=id,name,slug,description,sort_order&order=sort_order.asc"),
      supabaseRest("occasions?select=id,name,slug,subtitle,sort_order&order=sort_order.asc"),
      supabaseRest(
        "products?is_active=eq.true&select=id,name,slug,description,category_id,subcategory,price,original_price,images,featured_image,occasion_tags,recipient_tags,stock_status,is_featured,is_bestseller,is_new_arrival,created_at,updated_at,categories(id,name,slug)&order=is_featured.desc,created_at.desc"
      )
    ]);

    return jsonResponse(
      200,
      {
        categories: categories || [],
        occasions: occasions || [],
        products: (products || []).map((p) => ({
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
          is_featured: Boolean(p.is_featured),
          is_bestseller: Boolean(p.is_bestseller),
          is_new_arrival: Boolean(p.is_new_arrival),
          created_at: p.created_at,
          updated_at: p.updated_at
        }))
      },
      { "Cache-Control": "public, max-age=30, stale-while-revalidate=60" }
    );
  } catch (err) {
    return jsonResponse(err.statusCode || 500, {
      error: "Unable to load catalogue from database.",
      detail: err.message
    });
  }
}

