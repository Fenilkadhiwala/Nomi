import type { PendingProductGroup } from "./state";

export function referencesChoices(
  message: string,
  choices: PendingProductGroup[],
) {
  const text = message
    .toLowerCase()
    .trim()
    .replace(/[.!?]+$/, "");
  return (
    /^(?:the )?(?:(?:first|second|third|fourth|fifth)(?: one)?|(?:option )?\d+)$/.test(
      text,
    ) ||
    /\b(?:that one|those options|these options|of these|of those|the other one)\b/.test(
      text,
    ) ||
    choices.some((group) =>
      group.products.some((p) =>
        [p.name, p.brand, [p.brand, p.name].filter(Boolean).join(" ")].some(
          (label) => label?.toLowerCase() === text,
        ),
      ),
    )
  );
}

// Keep the complete message for conversation memory. Render a list only once,
// including on older messages that already contain formatted Markdown.
export function choiceCaption(
  content: string,
  choices?: PendingProductGroup[],
) {
  if (!choices?.length) return content;
  const normalize = (s: string) =>
    s
      .replace(/[\\*_]/g, "")
      .trim()
      .toLowerCase();
  const labels = new Set(choices.map((c) => normalize(c.itemHint)));
  const lines = content.split("\n");
  const keep: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const heading = normalize(lines[i]).match(
      /^(?:which (.+) would you like\?|here are the (?:matching )?options for (.+):)$/,
    );
    if (heading && labels.has(heading[1] ?? heading[2])) {
      let j = i + 1;
      while (j < lines.length && !lines[j].trim()) j++;
      if (/^\d+\. /.test(lines[j] ?? "")) {
        while (
          j < lines.length &&
          (/^\d+\. /.test(lines[j]) || !lines[j].trim())
        )
          j++;
        if (/^Requested quantity: \d+$/i.test(lines[j] ?? "")) j++;
        i = j - 1;
        continue;
      }
    }
    keep.push(lines[i]);
  }
  return keep.join("\n").trim();
}

// Match the whole turn so "perfect, add milk" can still be acted on.
export function isAcknowledgement(message: string) {
  const words = message.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  return /^(?:nomi )?(?:perfect+|great+|cool+|awesome|nice|excellent|amazing|wonderful|fantastic|brilliant|lovely|got it|all good|sounds good|ok(?:ay)?|alright|noted|lol|wow|well done|good job|no worries)(?: nomi)?$/.test(words);
}

// Only look up a short, standalone term. Other messages use normal chat routing.
export function standaloneTerm(message: string) {
  if (isAcknowledgement(message)) return null;
  const term = message
    .trim()
    .replace(/[.!?]+$/, "")
    .toLowerCase();
  if (
    !/^[a-z]{2,40}$/.test(term) ||
    /^(hi|hey|hello|thanks|yes|no|ok|okay|first|second|third|one|two|three|cancel|cart|expenses|order|checkout|add|remove|delete|nomi|help|more|all|the|and|or|it|this|that)$/.test(
      term,
    )
  )
    return null;
  return term;
}
