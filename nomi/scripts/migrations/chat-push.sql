-- Inherit the existing session ID type.
CREATE TABLE IF NOT EXISTS public.chat_push_devices AS
SELECT id AS session_id, NULL::text AS token FROM public.user_sessions WITH NO DATA;
CREATE UNIQUE INDEX IF NOT EXISTS chat_push_token ON public.chat_push_devices(token);
CREATE UNIQUE INDEX IF NOT EXISTS chat_push_session ON public.chat_push_devices(session_id);
