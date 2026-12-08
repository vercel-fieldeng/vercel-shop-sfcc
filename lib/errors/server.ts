import { notFound } from "next/navigation";
import { connection } from "next/server";

// Answers not found for this request only. Prerendering stops at `connection()`, so a record SFCC does not have is never built into a page's shell: a shell rebuilt after a not-found keeps the not-found document head, `noindex` included, once the record exists.
export async function notFoundForRequest(): Promise<never> {
  await connection();
  notFound();
}
