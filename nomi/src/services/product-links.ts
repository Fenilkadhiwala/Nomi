// Use only the descriptive path. Never fetch a chat URL or forward tracking parameters.
export function productLinks(text: string) {
  const matches = text.match(/https?:\/\/[^\s<>]+/gi) ?? [];
  const queries: string[] = [];
  for (const raw of matches.slice(0, 6)) {
    try {
      const url = new URL(raw);
      const host = url.hostname.replace(/^(www|m)\./, "");
      if (!["walmart.com", "costco.com", "instacart.com"].includes(host))
        continue;
      const path = decodeURIComponent(url.pathname);
      const slug = path
        .split("/")
        .filter(Boolean)
        .findLast(
          (s) =>
            /[a-z]/i.test(s) &&
            !["ip", "products", "store", "items", "product"].includes(s),
        );
      const label = (slug ?? "")
        .replace(/\.product\..*$/i, "")
        .replace(/^\d+-/, "")
        .replace(/[^A-Za-z0-9]+/g, " ")
        .trim()
        .slice(0, 140);
      queries.push(label);
    } catch {
      continue;
    }
  }
  return queries;
}
