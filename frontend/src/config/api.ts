const rawApiBaseUrl = process.env.NEXT_PUBLIC_API_BASE_URL;

if (!rawApiBaseUrl && process.env.NODE_ENV !== "production") {
  console.warn(
    "NEXT_PUBLIC_API_BASE_URL is not set. Falling back to http://localhost:4000/api/v1"
  );
}

const configuredApiBaseUrl = (
  rawApiBaseUrl || "http://localhost:4000/api/v1"
).replace(/\/+$/, "");

export function getApiBaseUrl(): string {
  // On deployed HTTPS frontends (e.g. Vercel), route browser calls through the
  // same-origin Next.js /api/v1 rewrite proxy so httpOnly cookies are strictly first-party.
  if (typeof window !== "undefined") {
    const { hostname } = window.location;
    const isLocalHost =
      hostname === "localhost" ||
      hostname === "127.0.0.1" ||
      hostname === "[::1]";

    if (!isLocalHost && process.env.NEXT_PUBLIC_DISABLE_API_PROXY !== "true") {
      return "/api/v1";
    }
  }

  return configuredApiBaseUrl;
}

export const API_BASE_URL = configuredApiBaseUrl;

type ApiEnvelope<T> = {
  statuscode: number;
  data: T;
  message: string;
  success: boolean;
};

type ApiRequestOptions = {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  body?: unknown;
  headers?: HeadersInit;
  skipAuthRefresh?: boolean;
};

const REFRESH_PATH = "/users/refresh-token";

let inflightRefreshPromise: Promise<boolean> | null = null;

function isAuthError(status: number, message: string) {
  const normalizedMessage = message.toLowerCase();
  if (status === 401) return true;

  if (status === 400) {
    return (
      normalizedMessage.includes("unauthorized") ||
      normalizedMessage.includes("access token") ||
      normalizedMessage.includes("jwt")
    );
  }

  return false;
}

async function tryRefreshAccessToken(): Promise<boolean> {
  if (inflightRefreshPromise) {
    return inflightRefreshPromise;
  }

  inflightRefreshPromise = (async () => {
    try {
      const refreshResponse = await fetch(`${getApiBaseUrl()}${REFRESH_PATH}`, {
        method: "POST",
        credentials: "include",
        cache: "no-store",
      });

      if (!refreshResponse.ok) return false;

      const refreshPayload =
        (await refreshResponse.json()) as ApiEnvelope<unknown>;
      return Boolean(refreshPayload.success);
    } catch {
      return false;
    } finally {
      inflightRefreshPromise = null;
    }
  })();

  return inflightRefreshPromise;
}

async function readEnvelope<T>(response: Response): Promise<ApiEnvelope<T>> {
  const contentType = response.headers.get("content-type") || "";
  if (!contentType.includes("application/json")) {
    return {
      statuscode: response.status,
      data: null as T,
      message: "Unexpected server response",
      success: false,
    };
  }

  return (await response.json()) as ApiEnvelope<T>;
}

export async function apiRequest<T>(
  path: string,
  options: ApiRequestOptions = {}
): Promise<T> {
  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  const url = `${getApiBaseUrl()}${normalizedPath}`;
  const isFormData =
    typeof FormData !== "undefined" && options.body instanceof FormData;

  const headers: HeadersInit = {
    ...(options.body && !isFormData
      ? { "Content-Type": "application/json" }
      : {}),
    ...(options.headers || {}),
  };

  const response = await fetch(url, {
    method: options.method || "GET",
    credentials: "include",
    cache: "no-store",
    headers,
    body: options.body
      ? isFormData
        ? (options.body as FormData)
        : JSON.stringify(options.body)
      : undefined,
  });

  const payload = await readEnvelope<T>(response);

  const canAttemptRefresh =
    !options.skipAuthRefresh &&
    normalizedPath !== REFRESH_PATH &&
    isAuthError(response.status, payload.message || "");

  if (canAttemptRefresh) {
    const refreshed = await tryRefreshAccessToken();
    if (refreshed) {
      return apiRequest<T>(normalizedPath, {
        ...options,
        skipAuthRefresh: true,
      });
    }
  }

  if (!response.ok || !payload.success) {
    throw new Error(payload.message || "API request failed");
  }

  return payload.data;
}
