import { notFound, redirect } from "next/navigation";
import { ZodError } from "zod";
import { NotFoundError } from "@/server/domain/errors";

/** Pages: a service NotFoundError becomes the framework's 404 page. */
export async function orNotFound<T>(promise: Promise<T>): Promise<T> {
  try {
    return await promise;
  } catch (error) {
    if (error instanceof NotFoundError) notFound();
    throw error;
  }
}

/** Pages: an invalid query string (e.g. ?page=abc) resets to the unfiltered list. */
export async function orResetQuery<T>(promise: Promise<T>, basePath: string): Promise<T> {
  try {
    return await promise;
  } catch (error) {
    if (error instanceof ZodError) redirect(basePath);
    throw error;
  }
}

/** Flattens Next's searchParams (string | string[] | undefined) to single strings. */
export function firstValues(params: Record<string, string | string[] | undefined>) {
  return Object.fromEntries(
    Object.entries(params).map(([k, v]) => [k, Array.isArray(v) ? v[0] : v]),
  ) as Record<string, string | undefined>;
}
