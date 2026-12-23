import axios from "axios";
import { useAuthStore } from "@/store/authStore";
import { toast } from "@/store/toastStore";
import { API_BASE_URL, AUTH_BASE_URL, AUTH_VIA_PROXY } from "@/lib/apiConfig";

const api = axios.create({
  baseURL: API_BASE_URL,
  withCredentials: true,
  headers: {
    "Content-Type": "application/json",
  },
});

api.interceptors.request.use((config) => {
  if (AUTH_VIA_PROXY && config.url?.startsWith("/auth/")) {
    config.baseURL = AUTH_BASE_URL;
  }
  const token = useAuthStore.getState().accessToken;
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

// Concurrent requests that all 401 at once must share a single refresh call —
// otherwise each one independently POSTs /auth/refresh, and the resulting
// race can rotate the refresh token cookie out from under a request that's
// still in flight.
let refreshPromise: Promise<string> | null = null;

function refreshAccessToken(): Promise<string> {
  if (!refreshPromise) {
    const csrfToken = useAuthStore.getState().csrfToken;
    refreshPromise = axios
      .post(
        `${AUTH_BASE_URL}/auth/refresh`,
        {},
        {
          withCredentials: true,
          headers: csrfToken ? { "x-csrf-token": csrfToken } : undefined,
        }
      )
      .then((response) => {
        const { accessToken, csrfToken: nextCsrfToken } = response.data;
        useAuthStore.getState().setAccessToken(accessToken);
        useAuthStore.getState().setCsrfToken(nextCsrfToken);
        return accessToken;
      })
      .finally(() => {
        refreshPromise = null;
      });
  }
  return refreshPromise;
}

/** True when the backend refused the request because the user's email isn't verified yet. */
export function isEmailUnverified(error: unknown): boolean {
  const res = (error as { response?: { status?: number; data?: { code?: string } } })?.response;
  return res?.status === 403 && res.data?.code === "EMAIL_UNVERIFIED";
}

// Pages load documents, folders, chats and workspaces at once; for an
// unverified user every one of those is refused. Show a single explanation
// (the banner above the page has the "Resend Link" button) instead of a
// stack of generic "Failed to load ..." errors.
let lastUnverifiedNotice = 0;
function noticeUnverified() {
  const now = Date.now();
  if (now - lastUnverifiedNotice < 10_000) return;
  lastUnverifiedNotice = now;
  toast.warning("Verify your email first", "Open the link we emailed you to use documents and chat. You can resend it from the banner at the top.");
}

let lastMaintenanceNotice = 0;
function noticeMaintenance(message?: string) {
  const now = Date.now();
  if (now - lastMaintenanceNotice < 30_000) return;
  lastMaintenanceNotice = now;
  toast.warning("Down for maintenance", message || "Please try again shortly.");
}

api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const original = error.config;

    if (isEmailUnverified(error)) {
      noticeUnverified();
      return Promise.reject(error);
    }

    if (error.response?.status === 503 && error.response?.data?.code === "MAINTENANCE") {
      noticeMaintenance(error.response.data.error);
      return Promise.reject(error);
    }

    // A 401 from login/register/etc. means "wrong credentials", not "session
    // expired": refreshing and redirecting would reload the login page and
    // wipe the error message and the typed email.
    const isAuthCall =
      typeof original?.url === "string" && original.url.startsWith("/auth/") &&
      // Needs a session, so an expired token should be refreshed as usual.
      original.url !== "/auth/change-password";
    if (error.response?.status === 401 && !original._retry && !isAuthCall) {
      original._retry = true;

      try {
        const accessToken = await refreshAccessToken();
        original.headers.Authorization = `Bearer ${accessToken}`;
        return api(original);
      } catch {
        useAuthStore.getState().logout();
        if (typeof window !== "undefined") {
          window.location.href = "/login";
        }
      }
    }

    return Promise.reject(error);
  }
);

export { refreshAccessToken };
export default api;
