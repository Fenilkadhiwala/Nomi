CREATE TABLE IF NOT EXISTS public.nomi_password_resets (
 user_id bigint PRIMARY KEY,
 digest text NOT NULL,
 expires_at timestamptz NOT NULL
);
ALTER TABLE public.nomi_password_resets ADD COLUMN IF NOT EXISTS reset_email text;
CREATE UNIQUE INDEX IF NOT EXISTS nomi_password_resets_digest ON public.nomi_password_resets(digest);
