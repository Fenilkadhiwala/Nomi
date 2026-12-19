import { useRef, useCallback, useState, useEffect } from "react";
import { AppState } from "react-native";
import { api } from "./api";
import { errorText } from "./ui";

export function useRefresh(refresh: () => void, ms: number) {
  const ref = useRef(refresh);
  ref.current = refresh;
  useEffect(() => {
    const subscription = AppState.addEventListener("change", (v) => {
      if (v === "active") ref.current();
    });
    const interval = setInterval(() => {
      if (AppState.currentState === "active") ref.current();
    }, ms);
    return () => {
      subscription.remove();
      clearInterval(interval);
    };
  }, [ms]);
}
export function useResource<T>(path: string) {
  const [data, setData] = useState<T>(),
    [error, setError] = useState(""),
    [loading, setLoading] = useState(true);
  const active = useRef<AbortController | null>(null);
  const refresh = useCallback(async () => {
    active.current?.abort();
    const ctrl = new AbortController();
    active.current = ctrl;
    try {
      const next = await api<T>(path, undefined, "GET", ctrl.signal);
      if (!ctrl.signal.aborted) {
        setData(next);
        setError("");
      }
    } catch (e) {
      if (!ctrl.signal.aborted) setError(errorText(e));
    } finally {
      if (!ctrl.signal.aborted) setLoading(false);
    }
  }, [path]);
  useEffect(() => {
    setData(undefined);
    setLoading(true);
    void refresh();
    return () => active.current?.abort();
  }, [refresh]);
  return { data, error, loading, refresh };
}
