import React, {
  createContext,
  useContext,
  useState,
  useEffect,
  useCallback,
  useMemo,
  useRef,
} from "react";
import {
  apiRequest,
  STORAGE_KEYS,
  loadSavedBackends,
  loadBackendTokens,
  saveBackendToken,
} from "../services/api.js";
import { localDb } from "../services/localDb.js";
import { DEFAULT_COLOR_THEME, resolveColorThemeId } from "../theme/theme.js";

const AppContext = createContext(null);

function detectSystemDark() {
  return (
    typeof window !== "undefined" &&
    window.matchMedia &&
    window.matchMedia("(prefers-color-scheme: dark)").matches
  );
}

export function AppProvider({ children }) {
  const [backends, setBackends] = useState(() => loadSavedBackends());
  const [activeBackendId, setActiveBackendId] = useState(
    () =>
      localStorage.getItem(STORAGE_KEYS.ACTIVE_BACKEND_ID) ||
      loadSavedBackends()[0]?.id ||
      "",
  );
  const [mode, setMode] = useState(
    () => localStorage.getItem(STORAGE_KEYS.MODE) || "",
  );
  const [themePref, setThemePref] = useState(
    () => localStorage.getItem(STORAGE_KEYS.THEME) || "system",
  );
  const [colorTheme, setColorThemeState] = useState(() =>
    resolveColorThemeId(
      localStorage.getItem(STORAGE_KEYS.COLOR_THEME) || DEFAULT_COLOR_THEME,
    ),
  );
  const [viewMode, setViewModeState] = useState(() => {
    const saved = localStorage.getItem(STORAGE_KEYS.VIEW_MODE);
    return saved === "table" || saved === "bubble" ? saved : "bubble";
  });
  const [systemDark, setSystemDark] = useState(() => detectSystemDark());

  const [user, setUser] = useState(null);
  const [backendHealth, setBackendHealth] = useState(null);
  const [toolbarContent, setToolbarContent] = useState(null);
  const skipNextSessionFetchRef = useRef(false);
  const [toast, setToast] = useState({
    open: false,
    severity: "info",
    message: "",
  });

  // Live system color-scheme listener
  useEffect(() => {
    if (!window.matchMedia) return undefined;
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const handler = (e) => setSystemDark(e.matches);
    mq.addEventListener("change", handler);
    return () => mq.removeEventListener("change", handler);
  }, []);

  const resolvedThemeMode =
    themePref === "system" ? (systemDark ? "dark" : "light") : themePref;

  const activeBackend = useMemo(
    () => backends.find((b) => b.id === activeBackendId) || null,
    [backends, activeBackendId],
  );
  const backendUrl = activeBackend?.url || "";
  const isOwner = Boolean(user?.isOwner || user?.role === "owner");

  const notify = useCallback((message, severity = "success") => {
    setToast({ open: true, severity, message });
  }, []);

  // Show deferred toast persisted across a full-page reload (e.g. after Refresh Cache)
  useEffect(() => {
    try {
      const raw = sessionStorage.getItem("subscript_post_reload_toast");
      if (raw) {
        sessionStorage.removeItem("subscript_post_reload_toast");
        const parsed = JSON.parse(raw);
        if (parsed?.message) {
          setToast({
            open: true,
            severity: parsed.severity || "success",
            message: parsed.message,
          });
        }
      }
    } catch {
      // ignore storage errors
    }
  }, []);

  const closeToast = useCallback(() => {
    setToast((prev) => ({ ...prev, open: false }));
  }, []);

  const setThemeMode = useCallback((nextPref) => {
    const valid = ["system", "light", "dark"].includes(nextPref)
      ? nextPref
      : "system";
    setThemePref(valid);
    localStorage.setItem(STORAGE_KEYS.THEME, valid);
  }, []);

  const setColorTheme = useCallback((nextColor) => {
    const valid = resolveColorThemeId(nextColor);
    setColorThemeState(valid);
    localStorage.setItem(STORAGE_KEYS.COLOR_THEME, valid);
  }, []);

  const setViewMode = useCallback((nextMode) => {
    const valid = nextMode === "table" ? "table" : "bubble";
    setViewModeState(valid);
    localStorage.setItem(STORAGE_KEYS.VIEW_MODE, valid);
  }, []);

  const persistBackends = useCallback((nextList) => {
    setBackends(nextList);
    localStorage.setItem(STORAGE_KEYS.BACKENDS, JSON.stringify(nextList));
  }, []);

  const refreshBackendSession = useCallback(
    async (targetBackend) => {
      const b = targetBackend || activeBackend;
      if (!b?.url) return null;
      const token = loadBackendTokens()[b.id] || "";
      const health = await apiRequest(b.url, "/api/health", { token: "" });
      setBackendHealth(health);
      if (health.initialized) {
        try {
          const me = await apiRequest(b.url, "/api/auth/me", { token });
          setUser(me.user);
        } catch {
          setUser(null);
        }
      } else {
        setUser(null);
      }
      return health;
    },
    [activeBackend],
  );

  useEffect(() => {
    if (skipNextSessionFetchRef.current) {
      skipNextSessionFetchRef.current = false;
      return;
    }
    if (mode === "backend" && activeBackend?.url) {
      refreshBackendSession(activeBackend).catch(() => {
        setBackendHealth(null);
        setUser(null);
      });
    }
  }, [mode, activeBackend, refreshBackendSession]);

  const addOrConnectBackend = useCallback(
    async ({ name, url }) => {
      const trimmedUrl = String(url || "").trim();
      if (!trimmedUrl) throw new Error("Backend URL cannot be empty");
      const health = await apiRequest(trimmedUrl, "/api/health", { token: "" });

      const existing = backends.find((b) => b.url === trimmedUrl);
      let chosen;
      if (existing) {
        chosen = {
          ...existing,
          name: String(name || "").trim() || existing.name,
        };
        persistBackends(
          backends.map((b) => (b.id === existing.id ? chosen : b)),
        );
      } else {
        chosen = {
          id: crypto.randomUUID ? crypto.randomUUID() : String(Date.now()),
          name: String(name || "").trim() || trimmedUrl,
          url: trimmedUrl,
        };
        persistBackends([...backends, chosen]);
      }

      skipNextSessionFetchRef.current = true;
      localStorage.setItem(STORAGE_KEYS.ACTIVE_BACKEND_ID, chosen.id);
      localStorage.setItem(STORAGE_KEYS.MODE, "backend");
      setActiveBackendId(chosen.id);
      setMode("backend");
      setBackendHealth(health);

      const savedToken = loadBackendTokens()[chosen.id] || "";
      if (health.initialized && savedToken) {
        try {
          const me = await apiRequest(chosen.url, "/api/auth/me", {
            token: savedToken,
          });
          setUser(me.user);
        } catch {
          setUser(null);
        }
      } else {
        setUser(null);
      }
      return { backend: chosen, health };
    },
    [backends, persistBackends],
  );

  const selectBackendById = useCallback(
    async (id) => {
      const found = backends.find((b) => b.id === id);
      if (!found) return;
      skipNextSessionFetchRef.current = true;
      localStorage.setItem(STORAGE_KEYS.ACTIVE_BACKEND_ID, found.id);
      localStorage.setItem(STORAGE_KEYS.MODE, "backend");
      setActiveBackendId(found.id);
      setMode("backend");
      await refreshBackendSession(found);
    },
    [backends, refreshBackendSession],
  );

  const removeBackendById = useCallback(
    (id) => {
      const next = backends.filter((b) => b.id !== id);
      persistBackends(next);
      saveBackendToken(id, "");
      if (activeBackendId === id) {
        const fallback = next[0]?.id || "";
        setActiveBackendId(fallback);
        localStorage.setItem(STORAGE_KEYS.ACTIVE_BACKEND_ID, fallback);
        if (!fallback) {
          setMode("local");
          localStorage.setItem(STORAGE_KEYS.MODE, "local");
          setUser(null);
        }
      }
    },
    [backends, activeBackendId, persistBackends],
  );

  const updateBackendById = useCallback(
    (id, { name, url }) => {
      const cleanName = String(name || "").trim();
      const cleanUrl = String(url || "").trim();
      if (!cleanUrl) return;
      persistBackends(
        backends.map((b) =>
          b.id === id
            ? { ...b, name: cleanName || cleanUrl, url: cleanUrl }
            : b,
        ),
      );
    },
    [backends, persistBackends],
  );

  const switchToLocalMode = useCallback(() => {
    localStorage.setItem(STORAGE_KEYS.MODE, "local");
    setMode("local");
    setUser(null);
  }, []);

  const setAuthenticated = useCallback(
    (nextUser, token) => {
      if (activeBackendId && token) {
        saveBackendToken(activeBackendId, token);
      }
      setUser(nextUser);
      setBackendHealth((prev) =>
        prev ? { ...prev, initialized: true } : { ok: true, initialized: true },
      );
    },
    [activeBackendId],
  );

  const logout = useCallback(async () => {
    if (mode === "backend" && backendUrl && activeBackendId) {
      const token = loadBackendTokens()[activeBackendId] || "";
      try {
        await apiRequest(backendUrl, "/api/auth/logout", {
          method: "POST",
          token,
        });
      } catch {
        // ignore
      }
      saveBackendToken(activeBackendId, "");
    }
    setUser(null);
  }, [mode, backendUrl, activeBackendId]);

  const clearLocalStorageData = useCallback(() => {
    localStorage.clear();
    setBackends([]);
    setActiveBackendId("");
    setMode("");
    setUser(null);
    setBackendHealth(null);
  }, []);

  const clearIndexedDbData = useCallback(async () => {
    await localDb.clearAll();
  }, []);

  const request = useCallback(
    (endpoint, options = {}) => {
      const token =
        options.token !== undefined
          ? options.token
          : activeBackendId
            ? loadBackendTokens()[activeBackendId] || ""
            : "";
      return apiRequest(backendUrl, endpoint, { ...options, token });
    },
    [backendUrl, activeBackendId],
  );

  const value = useMemo(
    () => ({
      mode,
      backends,
      activeBackend,
      backendUrl,
      themePref,
      resolvedThemeMode,
      colorTheme,
      viewMode,
      user,
      isOwner,
      backendHealth,
      toolbarContent,
      setToolbarContent,
      toast,
      notify,
      closeToast,
      setThemeMode,
      setColorTheme,
      setViewMode,
      addOrConnectBackend,
      selectBackendById,
      updateBackendById,
      removeBackendById,
      switchToLocalMode,
      setAuthenticated,
      logout,
      clearLocalStorageData,
      clearIndexedDbData,
      request,
    }),
    [
      mode,
      backends,
      activeBackend,
      backendUrl,
      themePref,
      resolvedThemeMode,
      colorTheme,
      viewMode,
      user,
      isOwner,
      backendHealth,
      toolbarContent,
      toast,
      notify,
      closeToast,
      setThemeMode,
      setColorTheme,
      setViewMode,
      addOrConnectBackend,
      selectBackendById,
      updateBackendById,
      removeBackendById,
      switchToLocalMode,
      setAuthenticated,
      logout,
      clearLocalStorageData,
      clearIndexedDbData,
      request,
    ],
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error("useApp must be used within AppProvider");
  return ctx;
}
