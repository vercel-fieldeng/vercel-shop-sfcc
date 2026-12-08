// Resolves to the fallback when the promise rejects, for reads a page can render without.
export async function withFallback<T>(promise: Promise<T>, fallback: T): Promise<T> {
  try {
    return await promise;
  } catch {
    return fallback;
  }
}
