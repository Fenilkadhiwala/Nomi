-- From nomi/: psql -X -h 127.0.0.1 -d local_db -f scripts/import-us-catalog.sql
\set ON_ERROR_STOP on
BEGIN;
SET LOCAL lock_timeout='5s';
CREATE TEMP TABLE incoming (
 sku text PRIMARY KEY CHECK (sku ~ '^[0-9]+$'), name text NOT NULL, brand text,
 category text NOT NULL,pack_size text,price integer NOT NULL CHECK(price>0),
 photo text CHECK (photo LIKE 'https://%'), words jsonb NOT NULL CHECK(jsonb_array_length(words)>0),
 observed date NOT NULL, link text NOT NULL, aisle text, pid int
) ON COMMIT DROP;
\copy incoming(sku,name,brand,category,pack_size,price,photo,words,observed,link,aisle) FROM 'data/us-groceries.csv' WITH (FORMAT csv,HEADER true)
DO $$ BEGIN
 IF (SELECT count(*) FROM incoming) <> 46480 THEN RAISE EXCEPTION 'Incomplete US catalog'; END IF;
END $$;
LOCK TABLE public.products IN SHARE ROW EXCLUSIVE MODE;
ALTER TABLE public.products ADD COLUMN IF NOT EXISTS catalog_active boolean NOT NULL DEFAULT true;
CREATE TABLE IF NOT EXISTS public.nomi_us_skus(
 sku text PRIMARY KEY,product_id int NOT NULL UNIQUE REFERENCES public.products(id) ON DELETE CASCADE,
 price_date date NOT NULL, product_url text NOT NULL, aisle text
);
UPDATE incoming i SET pid=s.product_id FROM public.nomi_us_skus s WHERE s.sku=i.sku;
-- Never reuse a historical product ID even if the sequence was behind a manual import.
SELECT setval('public.products_id_seq',greatest((SELECT max(id) FROM public.products),(SELECT last_value FROM public.products_id_seq)),true);
UPDATE incoming SET pid=nextval('public.products_id_seq') WHERE pid IS NULL;
UPDATE public.products p SET catalog_active=false
 WHERE catalog_active AND NOT EXISTS(SELECT 1 FROM incoming i WHERE i.pid=p.id);
INSERT INTO public.products AS p (id,name,brand,category,pack_size,price_cents,image_url,keywords,catalog_active)
 SELECT pid,name,brand,category,pack_size,price,coalesce(photo,'/api/product-image/'||pid),ARRAY(SELECT jsonb_array_elements_text(words)),true
 FROM incoming
 ON CONFLICT(id) DO UPDATE SET catalog_active=true,name=excluded.name,brand=excluded.brand,
 category=excluded.category,pack_size=excluded.pack_size,keywords=excluded.keywords,
 image_url=CASE WHEN p.image_url LIKE 'https://%' THEN p.image_url ELSE excluded.image_url END
 WHERE NOT p.catalog_active OR (p.name,p.brand,p.category,p.pack_size,p.keywords) IS DISTINCT FROM
 (excluded.name,excluded.brand,excluded.category,excluded.pack_size,excluded.keywords)
 OR (excluded.image_url LIKE 'https://%' AND p.image_url LIKE '/api/product-image/%');
-- Reruns preserve any more recent prices maintained by Nomi.
INSERT INTO public.nomi_us_skus SELECT sku,pid,observed,link,aisle FROM incoming ON CONFLICT(sku) DO NOTHING;
CREATE INDEX IF NOT EXISTS nomi_products_keywords_idx ON public.products USING gin(keywords);
CREATE INDEX IF NOT EXISTS nomi_products_terms_idx ON public.products USING gin(
 regexp_split_to_array(lower(coalesce(brand,'')||' '||name||' '||coalesce(pack_size,'')), '[^a-z0-9%]+')
);
ANALYZE public.products;
SELECT count(*) AS active,count(brand) AS branded,count(pack_size) AS sized,count(image_url) AS images FROM public.products WHERE catalog_active;
COMMIT;
