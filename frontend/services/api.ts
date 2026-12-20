"use client";

export class ApiError extends Error {
  status: number;
  code: string;
  details: Record<string, unknown>;

  constructor(status: number, message: string, code = "API_ERROR", details: Record<string, unknown> = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export async function apiFetch<T>(
  path: string,
  options: RequestInit & { idempotencyKey?: string } = {}
): Promise<T> {
  const { idempotencyKey, headers, ...rest } = options;
  const reqHeaders = new Headers(headers || {});
  if (!reqHeaders.has("Content-Type") && rest.body) {
    reqHeaders.set("Content-Type", "application/json");
  }
  reqHeaders.set("X-Requested-With", "XMLHttpRequest");
  if (idempotencyKey) {
    reqHeaders.set("Idempotency-Key", idempotencyKey);
  }

  const res = await fetch(path, {
    ...rest,
    headers: reqHeaders,
    credentials: "include",
    cache: "no-store",
  });

  if (res.status === 204) {
    return undefined as T;
  }

  const text = await res.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { message: text };
  }

  if (!res.ok) {
    const errObj = (data as { error?: { message?: string; code?: string; details?: Record<string, unknown> } })?.error;
    throw new ApiError(
      res.status,
      errObj?.message || `Request failed (${res.status})`,
      errObj?.code || "API_ERROR",
      errObj?.details || {}
    );
  }

  return data as T;
}
