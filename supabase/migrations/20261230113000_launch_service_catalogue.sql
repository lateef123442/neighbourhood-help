-- Keep the customer-facing catalogue aligned with the six agreed launch categories.
-- Plumbing and electrical remain separate service IDs for provider qualification and matching.
UPDATE public.services
SET active = id = ANY (ARRAY['laundry', 'cleaning', 'market', 'water', 'plumbing', 'electrical', 'waste']::text[]),
    updated_at = now()
WHERE active IS DISTINCT FROM (id = ANY (ARRAY['laundry', 'cleaning', 'market', 'water', 'plumbing', 'electrical', 'waste']::text[]));

UPDATE public.services
SET name = CASE id
      WHEN 'laundry' THEN 'Laundry'
      WHEN 'cleaning' THEN 'Cleaning'
      WHEN 'market' THEN 'Errands and Market'
      WHEN 'water' THEN 'Water'
      WHEN 'plumbing' THEN 'Plumbing'
      WHEN 'electrical' THEN 'Electrical'
      WHEN 'waste' THEN 'Waste Disposal'
      ELSE name
    END,
    description = CASE id
      WHEN 'laundry' THEN 'Pickup, washing, ironing, folding and delivery.'
      WHEN 'cleaning' THEN 'Room, hostel, apartment and compound cleaning.'
      WHEN 'market' THEN 'Market shopping, groceries, toiletries, item pickup and everyday neighbourhood errands.'
      WHEN 'water' THEN 'Drinking water and household water supply.'
      WHEN 'plumbing' THEN 'Pipe and tap repairs, leaks, blocked drains and plumbing fixes.'
      WHEN 'electrical' THEN 'Household electrical fault checks, sockets, switches and lighting repairs.'
      WHEN 'waste' THEN 'Household waste collection and responsible disposal.'
      ELSE description
    END,
    updated_at = now()
WHERE id IN ('laundry', 'cleaning', 'market', 'water', 'plumbing', 'electrical', 'waste');
