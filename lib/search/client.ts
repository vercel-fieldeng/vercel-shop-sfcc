"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { predictiveSearchAction } from "@/lib/search/action";
import type { PredictiveSearchResult } from "@/lib/search/types";

const DEBOUNCE_MS = 300;

export function usePredictiveSearch() {
  const [query, setQueryState] = useState("");
  const [results, setResults] = useState<PredictiveSearchResult | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  // Only the latest request may write results; earlier ones can resolve late.
  const requestRef = useRef(0);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const cancelPending = useCallback(() => {
    requestRef.current += 1;
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = null;
  }, []);

  useEffect(() => cancelPending, [cancelPending]);

  const setQuery = useCallback(
    (next: string) => {
      setActiveIndex(-1);
      setQueryState(next);
      cancelPending();

      const term = next.trim();
      if (!term) {
        setResults(null);
        setIsLoading(false);
        return;
      }

      setIsLoading(true);
      const request = requestRef.current;
      timerRef.current = setTimeout(() => {
        predictiveSearchAction(term)
          .then((result) => {
            if (requestRef.current === request) setResults(result);
          })
          .catch(() => {
            if (requestRef.current === request) setResults(null);
          })
          .finally(() => {
            if (requestRef.current === request) setIsLoading(false);
          });
      }, DEBOUNCE_MS);
    },
    [cancelPending],
  );

  const reset = useCallback(() => {
    cancelPending();
    setQueryState("");
    setResults(null);
    setIsLoading(false);
    setActiveIndex(-1);
  }, [cancelPending]);

  return {
    activeIndex,
    isLoading,
    query,
    reset,
    results,
    setActiveIndex,
    setQuery,
  };
}
