"use client";

import { useEffect, useRef, useState } from "react";

import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

import styles from "./NomiResponse.module.css";

interface StreamingMarkdownProps {
  content: string;
  streaming: boolean;
  onUpdate?: () => void;
  onComplete?: () => void;
}

export function StreamingMarkdown({
  content,
  streaming,
  onUpdate,
  onComplete,
}: StreamingMarkdownProps) {
  const [displayed, setDisplayed] = useState(streaming ? "" : content);

  const animatedRef = useRef(streaming);

  const completedRef = useRef(false);

  const updateRef = useRef(onUpdate);

  const completeRef = useRef(onComplete);

  useEffect(() => {
    updateRef.current = onUpdate;
    completeRef.current = onComplete;
  }, [onUpdate, onComplete]);

  useEffect(() => {
    if (streaming) {
      animatedRef.current = true;
      completedRef.current = false;
    }

    if (!animatedRef.current) {
      setDisplayed(content);
      return;
    }

    if (displayed === content) return;

    // Reveal small groups of characters.
    // Catch up faster if a large chunk arrives.
    const timer = window.setTimeout(() => {
      setDisplayed((previous) => {
        if (!content.startsWith(previous)) {
          return content;
        }

        const remaining = content.length - previous.length;

        const step = Math.min(32, Math.max(2, Math.ceil(remaining / 12)));

        return content.slice(0, previous.length + step);
      });
    }, 16);

    return () => {
      window.clearTimeout(timer);
    };
  }, [content, displayed, streaming]);

  useEffect(() => {
    updateRef.current?.();
  }, [displayed]);

  const revealing = animatedRef.current && displayed !== content;

  const active = streaming || revealing;

  useEffect(() => {
    if (!active && !completedRef.current) {
      completedRef.current = true;

      completeRef.current?.();
    }
  }, [active]);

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
