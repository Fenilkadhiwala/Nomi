export function extractAIText(content: unknown): string {
  if (typeof content === "string") {
    return content;
  }

  if (Array.isArray(content)) {
    return content
      .map((part) => {
        if (typeof part === "string") {
          return part;
        }

        if (
          part &&
          typeof part === "object" &&
          part.type === "text" &&
          typeof part.text === "string"
        ) {
          return part.text;
        }

        return "";
      })
      .join("");
  }

  return "";
}

export function formatAIResponse(content: unknown): string {
  let text = extractAIText(content);

  text = text.replace(/<(thinking|think)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, "");

  text = text.replace(/<(thinking|think)\b[^>]*>[\s\S]*$/gi, "");

  text = text.replace(/<\/?(thinking|think)\b[^>]*>/gi, "");

  return text.trim();
}
