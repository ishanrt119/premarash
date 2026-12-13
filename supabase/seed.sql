-- ============================================================================
-- PREMARASH — Initial Categories, Occasions & Clearly Labelled Sample Seed Data
-- IMPORTANT: Product rows below are SAMPLE SEED DATA for initial demonstration
-- across all 3 domains and budget brackets. Replace or delete them via /admin
-- once genuine Premarash inventory & pricing are added.
-- ============================================================================

-- Core 3 Product Domains
insert into public.categories (name, slug, description, sort_order)
values
  ('Jewellery', 'jewellery', 'Timeless Beauty, Thoughtfully Chosen.', 1),
  ('Gift Hampers', 'gift-hampers', 'Little Treasures, Beautifully Brought Together.', 2),
  ('Candles', 'candles', 'Light Up the Moments That Matter.', 3)
on conflict (slug) do update set
  name = excluded.name,
  description = excluded.description,
  sort_order = excluded.sort_order;

-- Discovery Occasions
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

-- Sample Starter Products (Clearly Labelled Demo Inventory Across Budget Brackets)
insert into public.products (
  name, slug, description, category_id, subcategory, price, original_price,
  images, featured_image, occasion_tags, recipient_tags,
  stock_status, is_featured, is_bestseller, is_new_arrival, is_active
)
select
  s.name, s.slug, s.description, c.id, s.subcategory, s.price, s.original_price,
  s.images, s.featured_image, s.occasion_tags, s.recipient_tags,
  s.stock_status, s.is_featured, s.is_bestseller, s.is_new_arrival, true
from (
  values
    -- JEWELLERY
    (
      'Golden Grace',
      'golden-grace',
      'Sample showcase item: delicate gold-toned earrings and pendant presentation styled for everyday poise and festive warmth.',
      'jewellery',
      'Earrings & Pendants',
      799.00,
      null::numeric,
      array['https://images.unsplash.com/photo-1792496834194-d4c447ee2855?auto=format&fit=crop&w=1000&q=85'],
      'https://images.unsplash.com/photo-1792496834194-d4c447ee2855?auto=format&fit=crop&w=1000&q=85',
      array['Birthday', 'Anniversary', 'Festivals', 'Just Because'],
      array['Gifts for Her', 'Gifts for Friends'],
      'in_stock', true, true, false
    ),
    (
      'The Heritage Edit',
      'the-heritage-edit',
      'Sample showcase item: traditional heirloom-inspired bangle pairing bringing classic Indian artistry to special celebrations.',
      'jewellery',
      'Bangles',
      1499.00,
      null::numeric,
      array['https://images.unsplash.com/photo-1758995116383-f51775896add?auto=format&fit=crop&w=1000&q=85', 'https://images.unsplash.com/photo-1787769499046-8a94b2de1f62?auto=format&fit=crop&w=1000&q=85'],
      'https://images.unsplash.com/photo-1758995116383-f51775896add?auto=format&fit=crop&w=1000&q=85',
      array['Wedding & Engagement', 'Festivals', 'Anniversary'],
      array['Gifts for Her', 'Gifts for Family'],
      'in_stock', true, true, true
    ),
    (
      'Timeless Details',
      'timeless-details',
      'Sample showcase item: minimalist keepsake ring box presentation designed for thoughtful milestones and quiet gestures.',
      'jewellery',
      'Rings & Keepsakes',
      449.00,
      null::numeric,
      array['https://images.unsplash.com/photo-1702721024418-704992dc3ec7?auto=format&fit=crop&w=1000&q=85'],
      'https://images.unsplash.com/photo-1702721024418-704992dc3ec7?auto=format&fit=crop&w=1000&q=85',
      array['Birthday', 'Thank You', 'Just Because'],
      array['Gifts for Her', 'Gifts for Friends', 'Gifts for Couples'],
      'in_stock', true, false, true
    ),

    -- GIFT HAMPERS
    (
      'The Little Surprise',
      'the-little-surprise',
      'Sample showcase item: an approachable ribbon-tied keepsake box crafted to brighten ordinary afternoons and thank-you notes.',
      'gift-hampers',
      'Mini Hampers',
      475.00,
      null::numeric,
      array['https://images.unsplash.com/photo-1549465220-1a8b9238cd48?auto=format&fit=crop&w=1000&q=85'],
      'https://images.unsplash.com/photo-1549465220-1a8b9238cd48?auto=format&fit=crop&w=1000&q=85',
      array['Thank You', 'Just Because', 'Birthday'],
      array['Gifts for Her', 'Gifts for Friends'],
      'in_stock', true, true, false
    ),
    (
      'The Celebration Box',
      'the-celebration-box',
      'Sample showcase item: thoughtfully arranged celebration hamper with festive wrapping for birthdays, hosts, and warm gatherings.',
      'gift-hampers',
      'Celebration Boxes',
      1299.00,
      null::numeric,
      array['https://images.unsplash.com/photo-1513201099705-a9746e1e201f?auto=format&fit=crop&w=1000&q=85', 'https://images.unsplash.com/photo-1764385827344-079d60aa9b8d?auto=format&fit=crop&w=1000&q=85'],
      'https://images.unsplash.com/photo-1513201099705-a9746e1e201f?auto=format&fit=crop&w=1000&q=85',
      array['Birthday', 'Festivals', 'Corporate Gifting', 'Housewarming'],
      array['Gifts for Family', 'Gifts for Friends', 'Corporate & Clients'],
      'in_stock', true, true, false
    ),
    (
      'The Signature Collection',
      'the-signature-collection',
      'Sample showcase item: generous bespoke gifting curation tailored for weddings, anniversaries, and gracious corporate milestones.',
      'gift-hampers',
      'Signature Hampers',
      2499.00,
      null::numeric,
      array['https://images.unsplash.com/photo-1771333336693-320011403561?auto=format&fit=crop&w=1000&q=85'],
      'https://images.unsplash.com/photo-1771333336693-320011403561?auto=format&fit=crop&w=1000&q=85',
      array['Wedding & Engagement', 'Anniversary', 'Corporate Gifting', 'Festivals'],
      array['Gifts for Couples', 'Gifts for Family', 'Corporate & Clients', 'Gifts for Him'],
      'made_to_order', true, false, true
    ),

    -- CANDLES
    (
      'The Serenity Candle',
      'the-serenity-candle',
      'Sample showcase item: clean ivory glass vessel candle bringing gentle warmth and calm ambience to living spaces.',
      'candles',
      'Jar Candles',
      399.00,
      null::numeric,
      array['https://images.unsplash.com/photo-1757688525739-8d1e13daf44f?auto=format&fit=crop&w=1000&q=85'],
      'https://images.unsplash.com/photo-1757688525739-8d1e13daf44f?auto=format&fit=crop&w=1000&q=85',
      array['Housewarming', 'Thank You', 'Just Because', 'Corporate Gifting'],
      array['Gifts for Him', 'Gifts for Friends', 'Corporate & Clients'],
      'in_stock', true, true, false
    ),
    (
      'The Golden Glow',
      'the-golden-glow',
      'Sample showcase item: warm amber-toned candle presentation styled to illuminate festive evenings and intimate celebrations.',
      'candles',
      'Festive Candles',
      699.00,
      null::numeric,
      array['https://images.unsplash.com/photo-1578767276337-6d606f66114e?auto=format&fit=crop&w=1000&q=85'],
      'https://images.unsplash.com/photo-1578767276337-6d606f66114e?auto=format&fit=crop&w=1000&q=85',
      array['Festivals', 'Anniversary', 'Housewarming'],
      array['Gifts for Couples', 'Gifts for Family', 'Gifts for Him'],
      'in_stock', true, true, true
    ),
    (
      'The Floral Edition',
      'the-floral-edition',
      'Sample showcase item: ivory pillar and botanical candle styling crafted for weddings, birthdays, and peaceful table settings.',
      'candles',
      'Decorative Candles',
      1099.00,
      null::numeric,
      array['https://images.unsplash.com/photo-1634588375890-6597ac4c1de4?auto=format&fit=crop&w=1000&q=85', 'https://images.unsplash.com/photo-1619695662967-3e739a597f47?auto=format&fit=crop&w=1000&q=85'],
      'https://images.unsplash.com/photo-1634588375890-6597ac4c1de4?auto=format&fit=crop&w=1000&q=85',
      array['Birthday', 'Wedding & Engagement', 'Housewarming', 'Thank You'],
      array['Gifts for Her', 'Gifts for Couples', 'Gifts for Family'],
      'in_stock', true, false, true
    )
) as s(
  name, slug, description, cat_slug, subcategory, price, original_price,
  images, featured_image, occasion_tags, recipient_tags,
  stock_status, is_featured, is_bestseller, is_new_arrival
)
join public.categories c on c.slug = s.cat_slug
on conflict (slug) do nothing;

