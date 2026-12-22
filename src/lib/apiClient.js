const AUTH_STORAGE_KEY = "bugarhub-api-auth-session-v1";
export const AUTH_CHANGED_EVENT = "bugarhub-auth-changed";

const API_BASE_URL = String(
  import.meta.env.VITE_API_BASE_URL || "http://127.0.0.1:8000"
).replace(/\/+$/, "");

let activeRefreshPromise = null;
const GET_CACHE_TTL_MS = 4000;
const inFlightGetRequests = new Map();
const recentGetCache = new Map();

export function clearApiGetCache() {
  inFlightGetRequests.clear();
  recentGetCache.clear();
}

function readStorage(storage) {
  try {
    const raw = storage.getItem(AUTH_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || !parsed.access_token) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function getAuthSession() {
  if (typeof window === "undefined") return null;
  return readStorage(window.sessionStorage) || readStorage(window.localStorage);
}

export function getAccessToken() {
  return getAuthSession()?.access_token || "";
}

export function getStoredAuthUser() {
  return getAuthSession()?.user || null;
}

export function setAuthSession(session, { remember, silent = false } = {}) {
  if (typeof window === "undefined") return;
  if (!session?.access_token) {
    clearAuthSession();
    return;
  }

  const hadLocal = Boolean(readStorage(window.localStorage));
  const useLocal = remember !== undefined ? Boolean(remember) : (hadLocal || !readStorage(window.sessionStorage));

  window.sessionStorage.removeItem(AUTH_STORAGE_KEY);
  window.localStorage.removeItem(AUTH_STORAGE_KEY);

  const storage = useLocal ? window.localStorage : window.sessionStorage;
  storage.setItem(AUTH_STORAGE_KEY, JSON.stringify(session));

  if (!silent) {
    clearApiGetCache();
    window.dispatchEvent(new CustomEvent(AUTH_CHANGED_EVENT, { detail: session }));
  }
}

export function clearAuthSession() {
  if (typeof window === "undefined") return;
  window.sessionStorage.removeItem(AUTH_STORAGE_KEY);
  window.localStorage.removeItem(AUTH_STORAGE_KEY);
  clearApiGetCache();
  window.dispatchEvent(new CustomEvent(AUTH_CHANGED_EVENT, { detail: null }));
}

function extractErrorMessage(payload, fallback) {
  if (payload && typeof payload === "object") {
    if (typeof payload.message === "string" && payload.message.trim()) {
      return payload.message.trim();
    }
    if (typeof payload.error === "string" && payload.error.trim()) {
      return payload.error.trim();
    }
    if (payload.errors && typeof payload.errors === "object") {
      const firstField = Object.values(payload.errors)[0];
      if (Array.isArray(firstField) && firstField[0]) {
        return String(firstField[0]);
      }
    }
  }
  return fallback;
}

async function refreshAccessToken() {
  if (activeRefreshPromise) return activeRefreshPromise;

  const current = getAuthSession();
  if (!current?.refresh_token) return null;

  activeRefreshPromise = (async () => {
    try {
      const response = await fetch(`${API_BASE_URL}/api/auth/refresh`, {
        method: "POST",
        headers: {
          Accept: "application/json",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ refresh_token: current.refresh_token }),
      });

      const payload = await response.json().catch(() => null);
      if (!response.ok || !payload?.access_token) {
        clearAuthSession();
        return null;
      }

      const wasLocal = Boolean(readStorage(window.localStorage));
      setAuthSession(payload, { remember: wasLocal, silent: true });
      return payload.access_token;
    } catch {
      return null;
    } finally {
      activeRefreshPromise = null;
    }
  })();

  return activeRefreshPromise;
}

export async function apiRequest(
  path,
  {
    method = "GET",
    body = undefined,
    headers = {},
    auth = true,
    isFormData = false,
    retryOn401 = true,
  } = {}
) {
  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  const url = normalizedPath.startsWith("/api")
    ? `${API_BASE_URL}${normalizedPath}`
    : `${API_BASE_URL}/api${normalizedPath}`;

  const upperMethod = String(method || "GET").toUpperCase();
  const isCacheableGet = upperMethod === "GET" && !isFormData;
  const cacheKey = isCacheableGet ? `${auth ? getAccessToken().slice(-12) : "pub"}:${url}` : "";

  if (!isCacheableGet) {
    // Setiap mutasi (POST/PUT/PATCH/DELETE) langsung bersihkan micro-cache GET agar data selalu segar.
    recentGetCache.clear();
  } else {
    const cached = recentGetCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.data;
    }

    const inFlight = inFlightGetRequests.get(cacheKey);
    if (inFlight) {
      return inFlight;
    }
  }

  const execute = async () => {
    const requestHeaders = {
      Accept: "application/json",
      ...headers,
    };

    if (!isFormData && body !== undefined && !requestHeaders["Content-Type"]) {
      requestHeaders["Content-Type"] = "application/json";
    }

    if (auth) {
      const token = getAccessToken();
      if (token) {
        requestHeaders.Authorization = `Bearer ${token}`;
      }
    }

    let response;
    try {
      response = await fetch(url, {
        method: upperMethod,
        headers: requestHeaders,
        body:
          body === undefined
            ? undefined
            : isFormData
              ? body
              : JSON.stringify(body),
      });
    } catch {
      const netError = new Error(
        "Tidak dapat terhubung ke server API BugarHub. Pastikan backend Laravel sedang berjalan."
      );
      netError.status = 0;
      throw netError;
    }

    if (response.status === 401 && auth && retryOn401 && getAuthSession()?.refresh_token) {
      const refreshedToken = await refreshAccessToken();
      if (refreshedToken) {
        return apiRequest(path, {
          method: upperMethod,
          body,
          headers,
          auth,
          isFormData,
          retryOn401: false,
        });
      }
    }

    const payload = await response.json().catch(() => null);

    if (!response.ok) {
      const err = new Error(
        extractErrorMessage(payload, `Permintaan gagal (${response.status}).`)
      );
      err.status = response.status;
      err.code = payload?.code || null;
      err.payload = payload;
      throw err;
    }

    if (isCacheableGet) {
      recentGetCache.set(cacheKey, {
        data: payload,
        expiresAt: Date.now() + GET_CACHE_TTL_MS,
      });
    }

    return payload;
  };

  if (!isCacheableGet) {
    return execute();
  }

  const promise = execute().finally(() => {
    inFlightGetRequests.delete(cacheKey);
  });
  inFlightGetRequests.set(cacheKey, promise);
  return promise;
}

export async function apiLogin({ email, password, portal, remember = true }) {
  const payload = await apiRequest("/auth/login", {
    method: "POST",
    auth: false,
    body: {
      email: String(email || "").trim().toLowerCase(),
      password,
      ...(portal ? { portal } : {}),
    },
  });

  setAuthSession(payload, { remember });
  return payload;
}

export async function apiRegister({
  fullName,
  email,
  phone,
  password,
  passwordConfirmation,
}) {
  return apiRequest("/auth/register", {
    method: "POST",
    auth: false,
    body: {
      full_name: fullName,
      email: String(email || "").trim().toLowerCase(),
      phone: phone || "",
      password,
      password_confirmation: passwordConfirmation,
    },
  });
}

export async function apiGetMe() {
  const payload = await apiRequest("/auth/me", { method: "GET", auth: true });
  const current = getAuthSession();
  if (current && payload?.user) {
    const wasLocal = Boolean(readStorage(window.localStorage));
    setAuthSession(
      { ...current, user: payload.user },
      { remember: wasLocal, silent: true }
    );
  }
  return payload?.user || null;
}

export async function apiLogout() {
  try {
    if (getAccessToken()) {
      await apiRequest("/auth/logout", {
        method: "POST",
        auth: true,
        retryOn401: false,
      });
    }
  } catch {
    // Tetap bersihkan sesi lokal meskipun token sudah expired.
  } finally {
    clearAuthSession();
  }
}

export async function apiForgotPassword({ email, redirectTo }) {
  return apiRequest("/auth/forgot-password", {
    method: "POST",
    auth: false,
    body: {
      email: String(email || "").trim().toLowerCase(),
      ...(redirectTo ? { redirect_to: redirectTo } : {}),
    },
  });
}

export async function apiUpdatePassword({ currentPassword, newPassword }) {
  return apiRequest("/auth/password", {
    method: "PUT",
    auth: true,
    body: {
      ...(currentPassword ? { currentPassword } : {}),
      newPassword,
    },
  });
}
