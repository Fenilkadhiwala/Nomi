export class StreamResponseFilter {
  private buffer = "";

  private insideThinking = false;

  push(chunk: string): string {
    this.buffer += chunk;

    let output = "";

    while (this.buffer.length > 0) {
      const tagStart = this.buffer.indexOf("<");

      // No potential tags remaining.
      if (tagStart === -1) {
        if (!this.insideThinking) {
          output += this.buffer;
        }

        this.buffer = "";
        break;
      }

      // Process text before the potential tag.
      if (tagStart > 0) {
        if (!this.insideThinking) {
          output += this.buffer.slice(0, tagStart);
        }

        this.buffer = this.buffer.slice(tagStart);
      }

      const tagEnd = this.buffer.indexOf(">");

      // Wait for the next chunk if the tag
      // has not finished arriving.
      if (tagEnd === -1) {
        break;
      }

      const tag = this.buffer.slice(0, tagEnd + 1);

      this.buffer = this.buffer.slice(tagEnd + 1);

      if (/^<(thinking|think)\b[^>]*>$/i.test(tag)) {
        this.insideThinking = true;
        continue;
      }

      if (/^<\/(thinking|think)\s*>$/i.test(tag)) {
        this.insideThinking = false;
        continue;
      }

      if (!this.insideThinking) {
        output += tag;
      }
    }

    return output;
  }

  flush(): string {
    const remaining = this.buffer;

    this.buffer = "";

    if (this.insideThinking) {
      return "";
    }

    // Do not expose unfinished reasoning tags.
    if (remaining.startsWith("<")) {
      return "";
    }

    return remaining;
  }
}
