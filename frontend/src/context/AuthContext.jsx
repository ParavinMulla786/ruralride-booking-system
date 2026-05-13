import { createContext, useContext, useEffect, useMemo, useState } from "react";
import { apiRequest } from "../api";
import { closeSocket } from "../socket";

const AuthContext = createContext(null);

export const AuthProvider = ({ children }) => {
  const [token, setToken] = useState(localStorage.getItem("rr_token") || "");
  const [refreshToken, setRefreshToken] = useState(localStorage.getItem("rr_refresh_token") || "");
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState(() => {
    try {
      const raw = localStorage.getItem("rr_user");
      return raw ? JSON.parse(raw) : null;
    } catch {
      localStorage.removeItem("rr_user");
      return null;
    }
  });

  useEffect(() => {
    const onTokenRefreshed = (event) => {
      if (event.detail?.token) setToken(event.detail.token);
    };
    const onAuthExpired = () => {
      setToken("");
      setRefreshToken("");
      setUser(null);
      closeSocket();
    };
    window.addEventListener("rr:token-refreshed", onTokenRefreshed);
    window.addEventListener("rr:auth-expired", onAuthExpired);
    return () => {
      window.removeEventListener("rr:token-refreshed", onTokenRefreshed);
      window.removeEventListener("rr:auth-expired", onAuthExpired);
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    const verifySession = async () => {
      if (!token) {
        setAuthReady(true);
        return;
      }
      try {
        const data = await apiRequest("/auth/me", { token });
        if (cancelled) return;
        const normalizedUser = data.user?.role === "user" ? { ...data.user, role: "customer" } : data.user;
        setUser(normalizedUser);
        localStorage.setItem("rr_user", JSON.stringify(normalizedUser));
      } catch {
        if (!cancelled) {
          setToken("");
          setRefreshToken("");
          setUser(null);
          closeSocket();
        }
      } finally {
        if (!cancelled) setAuthReady(true);
      }
    };
    verifySession();
    return () => {
      cancelled = true;
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const login = ({ token: newToken, refreshToken: newRefreshToken, user: newUser }) => {
    const normalizedUser = newUser?.role === "user" ? { ...newUser, role: "customer" } : newUser;
    setToken(newToken);
    setRefreshToken(newRefreshToken || "");
    setUser(normalizedUser);
    localStorage.setItem("rr_token", newToken);
    if (newRefreshToken) localStorage.setItem("rr_refresh_token", newRefreshToken);
    localStorage.setItem("rr_user", JSON.stringify(normalizedUser));
  };

  const logout = () => {
    const currentRefreshToken = localStorage.getItem("rr_refresh_token");
    if (currentRefreshToken) {
      apiRequest("/auth/logout", { method: "POST", body: { refreshToken: currentRefreshToken } }).catch(() => {});
    }
    setToken("");
    setRefreshToken("");
    setUser(null);
    closeSocket();
    localStorage.removeItem("rr_token");
    localStorage.removeItem("rr_refresh_token");
    localStorage.removeItem("rr_user");
  };

  const value = useMemo(() => ({ token, refreshToken, user, authReady, login, logout }), [token, refreshToken, user, authReady]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export const useAuth = () => useContext(AuthContext);
