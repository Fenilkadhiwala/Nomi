"use client";

import { useEffect, useRef, useState } from "react";

import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

import styles from "./NomiResponse.module.css";

interface StreamingMarkdownProps {
  content: string;
  streaming: boolean;
  animate?: boolean;
  onUpdate?: () => void;
  onComplete?: () => void;
}

export function StreamingMarkdown({
  content,
  streaming,
  animate = false,
  onUpdate,
  onComplete,
}: StreamingMarkdownProps) {
  // Keep one reveal clock while tokens arrive. Restarting a timeout on
  // every change can starve the renderer when chunks arrive quickly.
  const [live] = useState(streaming || animate);
  const [length, setLength] = useState(0);
  const target = useRef(content);
  const completed = useRef(false);
  const revealing = live && length < content.length;
  const displayed = revealing ? content.slice(0, length) : content;
  const active = streaming || revealing;

  useEffect(() => {
    target.current = content;
  }, [content]);
  useEffect(() => {
    if (!revealing) return;
    const reduced = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    const timer = window.setInterval(() => {
      setLength((shown) => {
        const text = target.current;
        if (reduced) return text.length;
        const left = text.length - shown;
        if (left <= 0) return text.length;
        const step = Math.max(1, Math.ceil(left / 32));
        let end = shown + step;
        if (/[\uD800-\uDBFF]/.test(text[end - 1])) end++;
        return Math.min(end, text.length);
      });
    }, 20);
    return () => window.clearInterval(timer);
  }, [revealing]);
  useEffect(() => {
    onUpdate?.();
  }, [displayed, onUpdate]);
  useEffect(() => {
    if (!active && !completed.current) {
      completed.current = true;
      onComplete?.();
    }
  }, [active, onComplete]);

  return (
    <div className={styles.markdown} aria-busy={active}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          table: ({ children }) => (
            <div className={styles.tableWrapper}>
              <table>{children}</table>
            </div>
          ),

          a: ({ children, href }) => (
            <a href={href} target="_blank" rel="noopener noreferrer">
              {children}
            </a>
          ),
        }}
      >
        {displayed}
      </ReactMarkdown>

      {active && <span className={styles.streamingCursor} aria-hidden="true" />}
    </div>
  );
}
