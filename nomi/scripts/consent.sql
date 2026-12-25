BEGIN;
CREATE TABLE IF NOT EXISTS public.nomi_consent (
 cart_id int NOT NULL, line_id int NOT NULL, terms jsonb NOT NULL, notified text,
 PRIMARY KEY(cart_id,line_id)
);
CREATE TABLE IF NOT EXISTS public.nomi_deadlines (
 cart_id int PRIMARY KEY, setter int NOT NULL, cutoff bigint NOT NULL
);
CREATE TABLE IF NOT EXISTS public.nomi_usage (
 group_id int NOT NULL, member_id int NOT NULL, preferences jsonb NOT NULL,
 PRIMARY KEY(group_id,member_id)
);
-- Existing active carts start at today's displayed price.
INSERT INTO public.nomi_consent(cart_id,line_id,terms)
SELECT c.id,i.id,jsonb_build_object('cap',p.price_cents,'rule','ask','original',p.name)
FROM public.carts c JOIN public.cart_items i ON i.cart_id=c.id JOIN public.products p ON p.id=i.product_id
WHERE c.status='active' ON CONFLICT DO NOTHING;
COMMIT;
