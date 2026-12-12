"use client";

import styles from "./NomiResponse.module.css";

export function ProcessingIndicator() {
  return (
    <div
      className={styles.processing}
      role="status"
      aria-label="Nomi is processing your request"
    >
      <span className={styles.processingDot} />

      <span className={styles.processingDot} />

      <span className={styles.processingDot} />
    </div>
  );
}
