export const SEARCH_TERM_MAX_LENGTH = 100;

// The search page for a term: `/search?q=term`.
export function getSearchUrl(term: string): string {
  return `/search?${new URLSearchParams({ q: term })}`;
}
