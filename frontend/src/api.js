import axios from "axios";

const API_BASE = import.meta.env.VITE_API_URL || import.meta.env.VITE_API_BASE_URL || "http://localhost:5001/api";

const client = axios.create({
  baseURL: API_BASE,
  timeout: 10000,
  headers: { "Content-Type": "application/json" }
});

const publicAuthPaths = new Set([
  "/auth/login",
  "/auth/register",
  "/auth/request-otp",
  "/auth/verify-otp",
  "/auth/refresh-token",
  "/auth/logout"
]);

let refreshPromise = null;

const clearStoredAuth = () => {
  localStorage.removeItem("rr_token");
  localStorage.removeItem("rr_refresh_token");
  localStorage.removeItem("rr_user");
  window.dispatchEvent(new CustomEvent("rr:auth-expired"));
};

const unwrapResponse = (responseData) => {
  if (responseData && typeof responseData === "object" && "success" in responseData && "data" in responseData) {
    return responseData.data;
  }
  return responseData;
};

const refreshAccessToken = async () => {
  const refreshToken = localStorage.getItem("rr_refresh_token");
  if (!refreshToken) return null;
  const { data: responseData } = await client.post("/auth/refresh-token", { refreshToken }).catch(() => ({ data: null }));
  const data = unwrapResponse(responseData);
  if (!data?.token) return null;
  if (data.token) {
    localStorage.setItem("rr_token", data.token);
    window.dispatchEvent(new CustomEvent("rr:token-refreshed", { detail: { token: data.token } }));
  }
  return data.token;
};

const getRefreshedToken = async () => {
  if (!refreshPromise) {
    refreshPromise = refreshAccessToken().finally(() => {
      refreshPromise = null;
    });
  }
  return refreshPromise;
};

export const apiRequest = async (path, { method = "GET", token, body } = {}) => {
  const currentToken = token || localStorage.getItem("rr_token") || "";
  const isPublic = publicAuthPaths.has(path);
  if (!currentToken && !isPublic) {
    clearStoredAuth();
    throw new Error("Please log in again");
  }
  try {
    const response = await client.request({
      url: path,
      method,
      data: body,
      headers: currentToken ? { Authorization: `Bearer ${currentToken}` } : undefined
    });
    return unwrapResponse(response.data);
  } catch (error) {
    if (error.response?.status === 401 && path !== "/auth/refresh-token" && path !== "/auth/logout") {
      const newToken = await getRefreshedToken();
      if (newToken) {
        const retry = await client.request({
          url: path,
          method,
          data: body,
          headers: { Authorization: `Bearer ${newToken}` }
        });
        return unwrapResponse(retry.data);
      }
      clearStoredAuth();
    }
    const data = error.response?.data || {};
    const validationMessage = Array.isArray(data.errors)
      ? data.errors.map((item) => item.message || item.msg).join(" ")
      : "";
    const apiError = data.error && data.error !== data.message ? `${data.message || "Request failed"}: ${data.error}` : data.message;
    throw new Error(validationMessage || apiError || error.message || "API request failed");
  }
};

export { API_BASE };
