import type { Line } from "./expense.service";
import { normalizeCartItemHint } from "../agents/grocery/guards/cartMutationRequestResolver";

// A single insertion, deletion, substitution or adjacent transposition.
export function near(a: string, b: string) {
  if (a === b) return true;
  if (
    Math.max(a.length, b.length) < 4 ||
    Math.abs(a.length - b.length) > 1 ||
    /\d/.test(a + b)
  )
    return false;
  if (a.length < b.length) return near(b, a);
  let i = 0;
  while (i < b.length && a[i] === b[i]) i++;
  if (a.length !== b.length) return a.slice(i + 1) === b.slice(i);
  return (
    a.slice(i + 1) === b.slice(i + 1) ||
    (a[i] === b[i + 1] &&
      a[i + 1] === b[i] &&
      a.slice(i + 2) === b.slice(i + 2))
  );
}

export function productWords(value: string) {
  return normalizeCartItemHint(
    value
      .toLowerCase()
      .replace(/(\d)(oz|ml|kg|lb|g)\b/g, "$1 $2")
      .replace(/[^\p{L}\p{N}%]+/gu, " "),
  )
    .split(" ")
    .filter(Boolean);
}
export function cartMatches(lines: Line[], input: string) {
  const terms = productWords(input.replace(/^(?:also |the )+/i, ""));
  if (!terms.length) return [];
  const find = (fuzzy: boolean) =>
    lines.filter((line) => {
      const words = productWords(line.name);
      let edits = 0;
      return terms.every((term) => {
        if (words.includes(term)) return true;
        return fuzzy && ++edits === 1 && words.some((w) => near(term, w));
      });
    });
  const exact = find(false);
  return exact.length ? exact : find(true);
}
export function clarifyProduct(term: string, matches: Line[]) {
  const choices = [...new Set(matches.map((l) => l.name))];
  return choices.length
    ? "Which " + term + " do you mean? " + choices.join(" or ") + "?"
    : "I couldn't find “" + term + "” in this cart. Which item did you mean?";
}
