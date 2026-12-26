// Older databases lack catalog_active. Treat an absent flag as active until catalog import.
import { pool } from "../lib/db/pool";
import { productWords } from "../services/matching";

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
  const normalizedItem = itemHint
    .trim()
    .toLowerCase()
    .replace(/\bsizwan\b/g, "schezwan")
    .replace(/\bchuteny\b/g, "chutney")
    .replace(/\bpanner\b/g, "paneer");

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
      WHERE (to_jsonb(products)->>'catalog_active') IS DISTINCT FROM 'false' AND (
           keywords @> ARRAY[$1]::text[]
           OR keywords && $2::text[]
           OR search_text % $1
           OR search_text %> $1)
      ORDER BY score DESC
      LIMIT 5
    `,
    [normalizedItem, normalizedItem.split(/[^a-z0-9]+/).filter(w=>w.length>=3)],
  );

  return rows;
}

// Exact catalog words avoid turning a short greeting into a fuzzy product match.
export async function lookupCatalogTerm(term: string, allowTypo = false) {
  const price = term.match(/\s+\$(\d+(?:\.\d{1,2})?)$/);
  term = term.slice(0, price?.index).replace(/(\d)(g|oz|lb|kg|ml)\b/g, "$1 $2");
  const { rows } = await pool.query<
    Pick<
      ProductSearchRow,
      "id" | "brand" | "name" | "pack_size" | "price_cents" | "image_url"
    >
  >(
    `SELECT id, brand, name, pack_size, price_cents,image_url FROM public.products
 WHERE (to_jsonb(products)->>'catalog_active') IS DISTINCT FROM 'false' AND ($1 NOT IN ('milk','eggs','butter','cream','fresh cream','dahi','paneer') OR category='dairy')
 AND ($1 NOT IN ('milk','whole milk','great value milk') OR lower(name) !~ '(yogurt|chocolate|powder|sweet|cream)')
 ${price ? "AND price_cents=$2" : ""}
 AND (keywords @> ARRAY[$1]::text[] OR (regexp_split_to_array(lower(coalesce(brand,'')||' '||name||' '||coalesce(pack_size,'')), '[^a-z0-9%]+') @> array_remove(regexp_split_to_array($1,'[^a-z0-9%]+'),'') AND $1 ~ '[a-z]'))
 ORDER BY
 ($1 IN ('onions','onion','potatoes','potato','tomatoes','tomato','apple','apples','bananas','banana','avocado','avocados','carrot','carrots','lettuce','garlic','ginger','pepper','peppers','strawberries','blueberries','mango','grapes','lemon','limes','cucumber','cilantro','spinach') AND category='produce') DESC,
 ($1 IN ('chicken','chicken breast','ground beef','salmon') AND category='meat & seafood') DESC,
 ($1 IN ('chicken','chicken breast') AND lower(name) LIKE '%boneless%' AND lower(name) NOT LIKE '%frozen%') DESC,
 ($1='water' AND category='beverages' AND lower(name) ~ '(drinking|spring|purified) water') DESC,
 ($1 IN ('whole milk','milk','great value milk') AND lower(pack_size) IN ('1 gal','52 oz','1/2 gal','128 fl oz','64 fl oz','half gallon','gallon')) DESC NULLS LAST,
 ($1='eggs' AND lower(pack_size) IN ('12 count','12 ct','18 count')) DESC NULLS LAST,
 ($1='bread' AND category='bakery') DESC NULLS LAST,
 ($1 IN ('whole milk','milk','great value milk') AND lower(pack_size) IN ('1 gal','128 fl oz','gallon')) DESC NULLS LAST,
 (lower(name)=$1) DESC, (image_url LIKE 'https://%') DESC NULLS LAST, ($1=ANY(keywords)) DESC NULLS LAST, similarity(search_text,$1) DESC NULLS LAST, id LIMIT 3`,
    price ? [term, Math.round(Number(price[1]) * 100)] : [term],
  );
  if (rows.length || !allowTypo) return rows;
  const words = productWords(term).filter((word) => word.length >= 3);
  if (!words.length) return rows;
  const candidates = await pool.query<(typeof rows)[number]>(
    `WITH query_words AS (
       SELECT DISTINCT word FROM unnest($1::text[]) AS word
     ), ranked AS (
       SELECT p.id,p.brand,p.name,p.pack_size,p.price_cents,p.image_url,
              count(*) FILTER (WHERE word_similarity(q.word,p.search_text)>=.4) AS matched_words,
              max(word_similarity(q.word,p.search_text)) AS word_score,
              similarity(p.name,$3) AS phrase_score,
              (p.category='produce' AND lower(p.pack_size) IN ('each','per lb')) AS loose_produce
       FROM public.products p JOIN query_words q
         ON (p.keywords @> ARRAY[q.word] OR p.search_text %> q.word OR p.search_text % q.word
             OR (length(q.word)>=5 AND p.search_text ILIKE '%'||left(q.word,3)||'%'))
       WHERE (to_jsonb(p)->>'catalog_active') IS DISTINCT FROM 'false' AND ($2::int IS NULL OR p.price_cents=$2)
       GROUP BY p.id
     )
     SELECT id,brand,name,pack_size,price_cents,image_url
     FROM ranked
     WHERE matched_words>0 AND word_score>=.30
     ORDER BY matched_words DESC, (word_score + phrase_score + CASE WHEN loose_produce AND word_score >= .50 THEN .35 ELSE 0 END) DESC,id
     LIMIT 3`,
    [words, price ? Math.round(Number(price[1]) * 100) : null, term],
  );
  return candidates.rows.map((p) => ({ ...p, approximate: true }));
}
