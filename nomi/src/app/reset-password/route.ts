// The token remains in the fragment. Never redeem a link on GET (mail scanners).
export function GET() {
  return new Response(
    `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Reset your Nomi password</title>
 <style>body{font:18px/1.5 system-ui;background:#f6f9f5;color:#13382e;margin:12vh auto;max-width:28em;padding:1.5em}h1{line-height:1.15}</style>
 <h1>Open the email on your iPhone</h1><p>Install the latest version of Nomi from TestFlight. Then press and hold the reset link in your email and choose Open in Nomi.</p>
 <p>Links expire after 15 minutes. If yours has expired, request a new one from the sign-in screen. Never forward this email.</p></html>`,
    {
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Referrer-Policy": "no-referrer",
        "Cache-Control": "no-store",
        "Content-Security-Policy":
          "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'",
      },
    },
  );
}
