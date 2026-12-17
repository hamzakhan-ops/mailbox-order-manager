/** Browser-side helper for the JSON API; always resolves to a result, never throws. */
export interface ApiError {
  code: string;
  message: string;
  details?: unknown;
}

export type ApiResult<T> =
  { ok: true; status: number; data: T } | { ok: false; status: number; error: ApiError };

export async function apiPost<T>(
  path: string,
  body?: unknown,
  headers: Record<string, string> = {},
): Promise<ApiResult<T>> {
  try {
    const res = await fetch(path, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
      credentials: "same-origin",
    });
    const json: unknown = await res.json().catch(() => null);
    if (res.ok) return { ok: true, status: res.status, data: json as T };
    const error = (json as { error?: ApiError } | null)?.error;
    return {
      ok: false,
      status: res.status,
      error: error ?? { code: "HTTP_ERROR", message: `Request failed (${res.status})` },
    };
  } catch {
    return {
      ok: false,
      status: 0,
      error: {
        code: "NETWORK_ERROR",
        message: "Could not reach the server. Check your connection.",
      },
    };
  }
}

/** Maps zod issue details from a VALIDATION_ERROR to { field: message }. */
export function fieldErrors(error: ApiError): Record<string, string> {
  if (error.code !== "VALIDATION_ERROR" || !Array.isArray(error.details)) return {};
  const out: Record<string, string> = {};
  for (const issue of error.details as { path?: string; message?: string }[]) {
    if (issue.path && issue.message && !out[issue.path]) out[issue.path] = issue.message;
  }
  return out;
}
