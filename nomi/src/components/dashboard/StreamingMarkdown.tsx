"use client";

import { useEffect, useState } from "react";

import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

interface StreamingMarkdownProps {
  content: string;
  streaming: boolean;
}

export function StreamingMarkdown({
  content,
  streaming,
}: StreamingMarkdownProps) {
  const [displayed, setDisplayed] = useState(streaming ? "" : content);

  useEffect(() => {
    if (!streaming) {
      setDisplayed(content);
      return;
    }

    const timer = window.setInterval(() => {
      setDisplayed((previous) => {
        if (!content.startsWith(previous)) {
          return content;
        }

        const remaining = content.length - previous.length;

        if (remaining <= 0) {
          return previous;
        }

        // Catch up faster if a large chunk arrives.
        const step = Math.max(1, Math.ceil(remaining / 8));

        return content.slice(0, previous.length + step);
      });
    }, 20);

    return () => {
      window.clearInterval(timer);
    };
  }, [content, streaming]);

  return (
    <ReactMarkdown remarkPlugins={[remarkGfm]}>
      {streaming ? displayed : content}
    </ReactMarkdown>
  );
}
