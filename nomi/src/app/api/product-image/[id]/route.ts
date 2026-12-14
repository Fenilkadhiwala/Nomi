import { getCurrentUser } from "@/src/lib/auth/auth";
import { pool } from "@/src/lib/db/pool";

// Catalog illustration for products without a verified supplier photo.
function escapeXml(text: string) {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}
export async function GET(
  _: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  if (!/^[1-9]\d{0,9}$/.test(id) || Number(id) > 2147483647)
    return new Response(null, { status: 404 });
  if (!(await getCurrentUser())) return new Response(null, { status: 401 });
  const {
    rows: [p],
  } = await pool.query(
    "SELECT name,brand,pack_size,category FROM public.products WHERE id=$1",
    [id],
  );
  if (!p) return new Response(null, { status: 404 });
  const colors = [
    "#ab4a30",
    "#345f99",
    "#316555",
    "#845292",
    "#af5f1e",
    "#355f7d",
  ];
  const color = colors[Number(id) % colors.length];
  const label = escapeXml(p.name.slice(0, 17));
  const brand = escapeXml((p.brand || p.category || "Nomi").slice(0, 17));
  const size = escapeXml((p.pack_size || "").slice(0, 16));
  const carton = /milk|juice|cream/i.test(p.name);
  const art =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 140 156" font-family="system-ui,sans-serif" text-anchor="middle"><ellipse cx="70" cy="142" rx="51" ry="6" fill="#192c2412"/><path fill="' +
    color +
    '" d="' +
    (carton
      ? "M22 38L39 9H101L118 38V140H22Z"
      : "M13 12H127L121 50V112L127 140H13L19 112V50Z") +
    '"/><path d="M23 40H117V117H23Z" fill="#fff4d7"/><path d="M33 21H107M33 132H107" stroke="#ffffff79" stroke-width="3"/><g fill="' +
    color +
    '" font-weight="bold"><text x="70" y="62" font-size="14" textLength="80" lengthAdjust="spacingAndGlyphs">' +
    brand +
    '</text><text x="70" y="85" font-size="16" textLength="86" lengthAdjust="spacingAndGlyphs">' +
    label +
    '</text><text x="70" y="106" font-size="10">' +
    size +
    "</text></g></svg>";
  return new Response(art, {
    headers: {
      "Content-Type": "image/svg+xml",
      "Content-Security-Policy": "default-src 'none'; sandbox",
      "Cache-Control": "private, max-age=86400",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
