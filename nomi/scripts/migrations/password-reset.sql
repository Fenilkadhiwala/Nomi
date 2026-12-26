CREATE TABLE IF NOT EXISTS public.nomi_password_resets (
 user_id bigint PRIMARY KEY,
 digest text NOT NULL,
 expires_at timestamptz NOT NULL
);
