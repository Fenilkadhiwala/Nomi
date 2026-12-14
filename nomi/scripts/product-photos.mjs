import { readFile } from "node:fs/promises";
// Match the catalog identity, never sequence IDs or fuzzy names.
export async function applyPhotos(db) {
  const photos = await readFile(
    new URL("../data/product-photos.json", import.meta.url),
    "utf8",
  );
  const result = await db.query(
    `UPDATE public.products p SET image_url=f.image_url
 FROM jsonb_to_recordset($1::jsonb) f(name text,brand text,pack_size text,image_url text)
 WHERE p.name=f.name AND coalesce(p.brand,'')=f.brand AND coalesce(p.pack_size,'')=f.pack_size
 AND (nullif(trim(p.image_url),'') IS NULL OR p.image_url LIKE '/api/product-image/%')
 AND f.image_url LIKE 'https://%'`,
    [photos],
  );
  console.log("Updated product photos:", result.rowCount);
}
