\set ON_ERROR_STOP on
BEGIN;
UPDATE public.products p SET catalog_active=NOT EXISTS(SELECT 1 FROM public.nomi_us_skus s WHERE s.product_id=p.id);
COMMIT;
