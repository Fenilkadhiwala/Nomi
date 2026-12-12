"use client";

import { useEffect, useState } from "react";

import { CopyIcon, CheckIcon } from "@phosphor-icons/react";

import { StreamingMarkdown } from "./StreamingMarkdown";

import styles from "./NomiResponse.module.css";

interface NomiResponseProps {
  content: string;
  streaming?: boolean;
  onUpdate?: () => void;
}

export function NomiResponse({
  content,
  streaming = false,
  onUpdate,
}: NomiResponseProps) {
  const [copied, setCopied] = useState(false);

  const [renderComplete, setRenderComplete] = useState(!streaming);

  useEffect(() => {
    if (streaming) {
      setRenderComplete(false);
    }
  }, [streaming]);

  useEffect(() => {
    if (!copied) return;

    const timer = window.setTimeout(() => {
      setCopied(false);
    }, 1800);

    return () => {
      window.clearTimeout(timer);
    };
  }, [copied]);

  async function copyResponse() {
    try {
      await navigator.clipboard.writeText(content);

      setCopied(true);
    } catch (error) {
      console.error("Unable to copy response:", error);
    }
  }

  return (
    <div className={styles.response}>
      <StreamingMarkdown
        content={content}
        streaming={streaming}
        onUpdate={onUpdate}
        onComplete={() => {
          setRenderComplete(true);
        }}
      />

      {!streaming && renderComplete && content.trim() && (
        <div className={styles.actions}>
          <button
            type="button"
            className={styles.actionButton}
            aria-label={copied ? "Response copied" : "Copy response"}
            title={copied ? "Copied" : "Copy response"}
            onClick={() => void copyResponse()}
          >
            {copied ? <CheckIcon size={17} /> : <CopyIcon size={17} />}
          </button>
        </div>
      )}
    </div>
  );
}
