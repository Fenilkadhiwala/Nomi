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
      WHERE $1 = ANY(keywords)
         OR similarity(search_text, $1) > 0.2
         OR EXISTS (
           SELECT 1
           FROM unnest(regexp_split_to_array(lower(concat_ws(' ', brand, name, pack_size)), '[^a-z0-9%]+')) AS product_word
           CROSS JOIN unnest(regexp_split_to_array($1, '[^a-z0-9%]+')) AS query_word
           WHERE length(query_word) >= 3
             AND greatest(similarity(product_word, query_word), word_similarity(product_word, query_word)) >= 0.30
         )
      ORDER BY score DESC
      LIMIT 5
    `,
    [normalizedItem],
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
 WHERE ($1 NOT IN ('milk','eggs','butter','cream','fresh cream','dahi','paneer') OR category='dairy')
 AND ($1 <> 'milk' OR lower(name) !~ '(yogurt|chocolate|powder|sweet|cream)')
 ${price ? "AND price_cents=$2" : ""}
 AND ($1 = ANY(keywords) OR (regexp_split_to_array(lower(concat_ws(' ',brand,name,pack_size)), '[^a-z0-9%]+') @> array_remove(regexp_split_to_array($1,'[^a-z0-9%]+'),'') AND $1 ~ '[a-z]'))
 ORDER BY ($1='milk' AND pack_size IN ('1 gal','52 oz','1/2 gal')) DESC NULLS LAST,
 ($1='bread' AND category='bakery') DESC NULLS LAST,
 (lower(name)=$1) DESC, ($1=ANY(keywords)) DESC NULLS LAST, similarity(search_text,$1) DESC NULLS LAST, id LIMIT 3`,
    price ? [term, Math.round(Number(price[1]) * 100)] : [term],
  );
  if (rows.length || !allowTypo) return rows;
  const words = productWords(term).filter((word) => word.length >= 3);
  if (!words.length) return rows;
  const candidates = await pool.query<(typeof rows)[number]>(
    `WITH query_words AS (
       SELECT DISTINCT word FROM unnest($1::text[]) AS word
     ), product_words AS (
       SELECT p.id,p.brand,p.name,p.pack_size,p.price_cents,p.image_url,p.search_text,
              word
       FROM public.products p
       CROSS JOIN LATERAL unnest(
         p.keywords || regexp_split_to_array(lower(concat_ws(' ',p.brand,p.name,p.pack_size)),'[^a-z0-9%]+')
       ) AS word
       WHERE ($2::int IS NULL OR p.price_cents=$2) AND length(word)>=3
     ), ranked AS (
       SELECT p.id,p.brand,p.name,p.pack_size,p.price_cents,p.image_url,
              count(DISTINCT q.word) FILTER (
                WHERE greatest(similarity(p.word,q.word),word_similarity(q.word,p.word)) >= .30
              ) AS matched_words,
              max(greatest(similarity(p.word,q.word),word_similarity(q.word,p.word))) AS word_score,
              similarity(max(p.search_text),$3) AS phrase_score
       FROM product_words p CROSS JOIN query_words q
       GROUP BY p.id,p.brand,p.name,p.pack_size,p.price_cents,p.image_url
     )
     SELECT id,brand,name,pack_size,price_cents,image_url
     FROM ranked
     WHERE matched_words>0 AND word_score>=.30
     ORDER BY matched_words DESC,word_score DESC,phrase_score DESC,id
     LIMIT 3`,
    [words, price ? Math.round(Number(price[1]) * 100) : null, term],
  );
  return candidates.rows.map((p) => ({ ...p, approximate: true }));
}
