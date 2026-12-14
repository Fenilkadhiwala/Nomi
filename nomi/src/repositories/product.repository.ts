import { pool } from "../lib/db/pool";

export type ProductSearchRow = {
  id: number;
  name: string;
  brand: string | null;
  category: string;
  pack_size: string | null;
  price_cents: number;
  image_url: string | null;
  keywords: string[];
  search_text: string | null;
  score: number;
};

export async function searchProducts(
  itemHint: string,
): Promise<ProductSearchRow[]> {
  const normalizedItem = itemHint.trim().toLowerCase();

  if (!normalizedItem) {
    return [];
  }

  const { rows } = await pool.query<ProductSearchRow>(
    `
      SELECT
        id,
        name,
        brand,
        category,
        pack_size,
        price_cents,
        image_url,
        keywords,
        search_text,
        similarity(search_text, $1) AS score
      FROM products
      WHERE $1 = ANY(keywords)
         OR similarity(search_text, $1) > 0.2
      ORDER BY score DESC
      LIMIT 5
    `,
    [normalizedItem],
  );

  return rows;
}

// Exact catalog words avoid turning a short greeting into a fuzzy product match.
export async function lookupCatalogTerm(term: string) {
  const { rows } = await pool.query<
    Pick<
      ProductSearchRow,
      "id" | "brand" | "name" | "pack_size" | "price_cents" | "image_url"
    >
  >(
    `SELECT id, brand, name, pack_size, price_cents,image_url FROM public.products
 WHERE ($1 NOT IN ('milk','eggs','butter','cream','fresh cream','dahi','paneer') OR category='dairy')
 AND ($1 <> 'milk' OR lower(name) !~ '(yogurt|chocolate|powder|sweet|cream)')
 AND ($1 = ANY(keywords) OR (regexp_split_to_array(lower(concat_ws(' ',brand,name)), '[^a-z0-9%]+') @> array_remove(regexp_split_to_array($1,'[^a-z0-9%]+'),'') AND $1 ~ '[a-z0-9]'))
 ORDER BY ($1='milk' AND pack_size IN ('1 gal','52 oz','1/2 gal')) DESC NULLS LAST,
 ($1='bread' AND category='bakery') DESC NULLS LAST,
 (lower(name)=$1) DESC, ($1=ANY(keywords)) DESC NULLS LAST, similarity(search_text,$1) DESC NULLS LAST, id LIMIT 3`,
    [term],
  );
  return rows;
}
