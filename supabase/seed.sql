-- ============================================================================
-- PREMARASH — Initial Categories, Occasions & Clearly Labelled Sample Seed Data
-- Run AFTER supabase/schema.sql and supabase/migrations/001_ecommerce.sql.
-- Gift Hamper photos use the authentic Premarash photographs from the repo root.
-- Replace or edit inventory anytime via /admin.
-- ============================================================================

insert into public.categories (name, slug, description, sort_order)
values
  ('Jewellery', 'jewellery', 'Timeless Beauty, Thoughtfully Chosen.', 1),
  ('Gift Hampers', 'gift-hampers', 'Little Treasures, Beautifully Brought Together.', 2),
  ('Candles', 'candles', 'Light Up the Moments That Matter.', 3)
on conflict (slug) do update set
  name = excluded.name,
  description = excluded.description,
  sort_order = excluded.sort_order;

insert into public.occasions (name, slug, subtitle, sort_order)
values
  ('Birthday', 'birthday', 'Jewellery, Hampers & Candles', 1),
  ('Anniversary', 'anniversary', 'Timeless Keepsakes', 2),
  ('Wedding & Engagement', 'wedding-engagement', 'Heritage Elegance', 3),
  ('Festivals', 'festivals', 'Warmth & Celebration', 4),
  ('Housewarming', 'housewarming', 'Light & Ambience', 5),
  ('Corporate Gifting', 'corporate-gifting', 'Refined Appreciation', 6),
  ('Thank You', 'thank-you', 'Gracious Gestures', 7),
  ('Just Because', 'just-because', 'Little Surprises', 8)
on conflict (slug) do update set
  name = excluded.name,
  subtitle = excluded.subtitle,
  sort_order = excluded.sort_order;

insert into public.products (
  name, slug, description, category_id, subcategory, price, original_price,
  images, featured_image, occasion_tags, recipient_tags,
  stock_status, stock_quantity, is_featured, is_bestseller, is_new_arrival, is_active
)
select
  s.name, s.slug, s.description, c.id, s.subcategory, s.price, s.original_price,
  s.images, s.featured_image, s.occasion_tags, s.recipient_tags,
  s.stock_status, s.stock_quantity, s.is_featured, s.is_bestseller, s.is_new_arrival, true
from (
  values
    -- JEWELLERY
    (
      'Golden Grace',
      'golden-grace',
      'Delicate gold-toned earrings and pendant presentation styled for everyday poise and festive warmth.',
      'jewellery',
      'Earrings & Pendants',
      799.00,
      null::numeric,
      array['https://images.unsplash.com/photo-1792496834194-d4c447ee2855?auto=format&fit=crop&w=1000&q=85'],
      'https://images.unsplash.com/photo-1792496834194-d4c447ee2855?auto=format&fit=crop&w=1000&q=85',
      array['Birthday', 'Anniversary', 'Festivals', 'Just Because'],
      array['Gifts for Her', 'Gifts for Friends'],
      'in_stock', 12, true, true, false
    ),
    (
      'The Heritage Edit',
      'the-heritage-edit',
      'Traditional heirloom-inspired bangle pairing bringing classic Indian artistry to special celebrations.',
      'jewellery',
      'Bangles',
      1499.00,
      null::numeric,
      array['https://images.unsplash.com/photo-1758995116383-f51775896add?auto=format&fit=crop&w=1000&q=85', 'https://images.unsplash.com/photo-1787769499046-8a94b2de1f62?auto=format&fit=crop&w=1000&q=85'],
      'https://images.unsplash.com/photo-1758995116383-f51775896add?auto=format&fit=crop&w=1000&q=85',
      array['Wedding & Engagement', 'Festivals', 'Anniversary'],
      array['Gifts for Her', 'Gifts for Family'],
      'in_stock', 8, true, true, true
    ),
    (
      'Timeless Details',
      'timeless-details',
      'Minimalist keepsake ring box presentation designed for thoughtful milestones and quiet gestures.',
      'jewellery',
      'Rings & Keepsakes',
      449.00,
      null::numeric,
      array['https://images.unsplash.com/photo-1702721024418-704992dc3ec7?auto=format&fit=crop&w=1000&q=85'],
      'https://images.unsplash.com/photo-1702721024418-704992dc3ec7?auto=format&fit=crop&w=1000&q=85',
      array['Birthday', 'Thank You', 'Just Because'],
      array['Gifts for Her', 'Gifts for Friends', 'Gifts for Couples'],
      'in_stock', 15, true, false, true
    ),

    -- GIFT HAMPERS (real Premarash product photography)
    (
      'The Blush Crate Hamper',
      'the-blush-crate-hamper',
      'Wooden-handle hamper crate draped in blush organza ribbon with floral accents and curated indulgent treats.',
      'gift-hampers',
      'Celebration Crates',
      949.00,
      null::numeric,
      array['IMG_0712.PNG'],
      'IMG_0712.PNG',
      array['Thank You', 'Just Because', 'Birthday'],
      array['Gifts for Her', 'Gifts for Friends'],
      'in_stock', 10, true, true, false
    ),
    (
      'The Royal Peacock Tray Hamper',
      'the-royal-peacock-tray-hamper',
      'Signature peacock-motif tray wrapped in shimmering gold-edged tulle with festive assortments and keepsake holder.',
      'gift-hampers',
      'Festive & Wedding Trays',
      2199.00,
      null::numeric,
      array['IMG_0713.PNG'],
      'IMG_0713.PNG',
      array['Festivals', 'Wedding & Engagement', 'Housewarming', 'Corporate Gifting'],
      array['Gifts for Family', 'Gifts for Couples', 'Corporate & Clients'],
      'in_stock', 6, true, true, true
    ),
    (
      'The Gentleman''s Sage Edit',
      'the-gentlemans-sage-edit',
      'Refined white keepsake box pairing a sage-green knit polo, classic timepiece presentation, and fresh white roses.',
      'gift-hampers',
      'Luxury Keepsake Boxes',
      2499.00,
      null::numeric,
      array['IMG_0715.PNG', 'IMG_0714.PNG'],
      'IMG_0715.PNG',
      array['Birthday', 'Anniversary', 'Corporate Gifting'],
      array['Gifts for Him', 'Gifts for Couples', 'Corporate & Clients'],
      'in_stock', 5, true, false, true
    ),
    (
      'The Blossom Basket',
      'the-blossom-basket',
      'Woven floral wicker basket brimming with blush roses, lilies, skincare treats, and a satin-bow Premarash tag.',
      'gift-hampers',
      'Floral Baskets',
      1799.00,
      null::numeric,
      array['IMG_0716.PNG'],
      'IMG_0716.PNG',
      array['Birthday', 'Anniversary', 'Thank You'],
      array['Gifts for Her', 'Gifts for Family', 'Gifts for Friends'],
      'in_stock', 7, true, true, true
    ),

    -- CANDLES
    (
      'The Serenity Candle',
      'the-serenity-candle',
      'Clean ivory glass vessel candle bringing gentle warmth and calm ambience to living spaces.',
      'candles',
      'Jar Candles',
      399.00,
      null::numeric,
      array['https://images.unsplash.com/photo-1757688525739-8d1e13daf44f?auto=format&fit=crop&w=1000&q=85'],
      'https://images.unsplash.com/photo-1757688525739-8d1e13daf44f?auto=format&fit=crop&w=1000&q=85',
      array['Housewarming', 'Thank You', 'Just Because', 'Corporate Gifting'],
      array['Gifts for Him', 'Gifts for Friends', 'Corporate & Clients'],
      'in_stock', 20, true, true, false
    ),
    (
      'The Golden Glow',
      'the-golden-glow',
      'Warm amber-toned candle presentation styled to illuminate festive evenings and intimate celebrations.',
      'candles',
      'Festive Candles',
      699.00,
      null::numeric,
      array['https://images.unsplash.com/photo-1578767276337-6d606f66114e?auto=format&fit=crop&w=1000&q=85'],
      'https://images.unsplash.com/photo-1578767276337-6d606f66114e?auto=format&fit=crop&w=1000&q=85',
      array['Festivals', 'Anniversary', 'Housewarming'],
      array['Gifts for Couples', 'Gifts for Family', 'Gifts for Him'],
      'in_stock', 14, true, true, true
    ),
    (
      'The Floral Edition',
      'the-floral-edition',
      'Ivory pillar and botanical candle styling crafted for weddings, birthdays, and peaceful table settings.',
      'candles',
      'Decorative Candles',
      1099.00,
      null::numeric,
      array['https://images.unsplash.com/photo-1634588375890-6597ac4c1de4?auto=format&fit=crop&w=1000&q=85', 'https://images.unsplash.com/photo-1619695662967-3e739a597f47?auto=format&fit=crop&w=1000&q=85'],
      'https://images.unsplash.com/photo-1634588375890-6597ac4c1de4?auto=format&fit=crop&w=1000&q=85',
      array['Birthday', 'Wedding & Engagement', 'Housewarming', 'Thank You'],
      array['Gifts for Her', 'Gifts for Couples', 'Gifts for Family'],
      'in_stock', 10, true, false, true
    )
) as s(
  name, slug, description, cat_slug, subcategory, price, original_price,
  images, featured_image, occasion_tags, recipient_tags,
  stock_status, stock_quantity, is_featured, is_bestseller, is_new_arrival
)
join public.categories c on c.slug = s.cat_slug
on conflict (slug) do update set
  images = excluded.images,
  featured_image = excluded.featured_image,
  stock_quantity = excluded.stock_quantity;
