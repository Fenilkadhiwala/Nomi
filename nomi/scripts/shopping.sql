BEGIN;
-- Presence marks a shared line. A new line is personal by default.
-- The app validates existing group, cart and member IDs in its transaction.
-- Only create dependencies between tables owned by this migration.
CREATE TABLE IF NOT EXISTS public.nomi_shared_lines (
  cart_id integer NOT NULL,
  item_id integer NOT NULL,
  PRIMARY KEY (cart_id, item_id)
);

-- NULL means everyone, otherwise the exact subset selected by the requester.
ALTER TABLE public.nomi_shared_lines ADD COLUMN IF NOT EXISTS member_ids integer[];
CREATE TABLE IF NOT EXISTS public.nomi_product_picks (
 id bigserial PRIMARY KEY,
 group_id int NOT NULL, user_id int NOT NULL, term text NOT NULL,
 product_id int NOT NULL, message_id bigint, item_index int,
 picked_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE (group_id,user_id,message_id,item_index)
);
CREATE INDEX IF NOT EXISTS nomi_pick_history ON public.nomi_product_picks(group_id,term,id DESC);
-- Preserve existing photos. The local thumbnail route renders a catalog label for missing photos.
UPDATE public.products SET image_url='/api/product-image/' || id::text
 WHERE nullif(trim(image_url),'') IS NULL;

-- One immutable basket per checkout. Payment and repayments are recorded separately.
CREATE TABLE IF NOT EXISTS public.nomi_orders (
  id serial PRIMARY KEY,
  group_id integer NOT NULL,
  cart_id integer NOT NULL UNIQUE,
  payer_id integer NOT NULL,
  basket jsonb NOT NULL,
  receipt jsonb,
  status text NOT NULL DEFAULT 'placed' CHECK (status IN ('placed','paid','cancelled')),
  fee_cents integer NOT NULL DEFAULT 0 CHECK (fee_cents >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  paid_at timestamptz
);
CREATE INDEX IF NOT EXISTS nomi_orders_group ON public.nomi_orders(group_id,id DESC);
CREATE TABLE IF NOT EXISTS public.nomi_repayments (
  order_id integer NOT NULL REFERENCES public.nomi_orders(id),
  member_id integer NOT NULL,
  cents integer NOT NULL CHECK (cents > 0),
  received_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (order_id,member_id)
);
-- One resumable checkout per household, independent of per-sender graph threads.
CREATE TABLE IF NOT EXISTS public.nomi_checkout (
 group_id integer PRIMARY KEY,
 token uuid NOT NULL UNIQUE,
 version text NOT NULL,
 initiator integer NOT NULL,
 phase text NOT NULL CHECK (phase IN ('review','payer','approval')),
 payer integer,
 expires_at timestamptz NOT NULL,
 CHECK ((phase='approval')=(payer IS NOT NULL))
);
ALTER TABLE public.nomi_orders ADD COLUMN IF NOT EXISTS ordered_by integer;
UPDATE public.nomi_orders SET ordered_by=payer_id WHERE ordered_by IS NULL;
ALTER TABLE public.nomi_orders ADD COLUMN IF NOT EXISTS payment_mode text NOT NULL DEFAULT 'external';
ALTER TABLE public.nomi_orders ADD COLUMN IF NOT EXISTS stripe_session text;
ALTER TABLE public.nomi_orders ADD COLUMN IF NOT EXISTS payment_attempt uuid DEFAULT gen_random_uuid();
CREATE UNIQUE INDEX IF NOT EXISTS nomi_stripe_once ON public.nomi_orders(stripe_session) WHERE stripe_session IS NOT NULL;
CREATE TABLE IF NOT EXISTS public.nomi_order_details(
 order_id integer PRIMARY KEY REFERENCES public.nomi_orders(id),
 method text NOT NULL,
 delivery_address text
);
CREATE TABLE IF NOT EXISTS public.nomi_expense_shares (
 order_id integer NOT NULL REFERENCES public.nomi_orders(id),
 member_id integer NOT NULL,
 cents integer NOT NULL CHECK (cents>=0),
 PRIMARY KEY(order_id,member_id)
);
CREATE TABLE IF NOT EXISTS public.nomi_repayment_claims (
 order_id integer NOT NULL REFERENCES public.nomi_orders(id),
 member_id integer NOT NULL,
 cents integer NOT NULL CHECK (cents>0),
 PRIMARY KEY(order_id,member_id)
);
COMMIT;
