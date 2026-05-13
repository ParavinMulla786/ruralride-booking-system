import { lazy, Suspense, useEffect, useState } from "react";
import { ChevronDown, Circle, Menu } from "lucide-react";
import { useAuth } from "./context/AuthContext";
import ErrorBoundary from "./components/ErrorBoundary";
import LanguageToggle from "./components/LanguageToggle";
import NotificationCenter from "./components/NotificationCenter";
import { translations } from "./i18n";

const LoginPage = lazy(() => import("./pages/LoginPage"));
const UserDashboard = lazy(() => import("./pages/UserDashboard"));
const DriverDashboard = lazy(() => import("./pages/DriverDashboard"));
const AdminDashboard = lazy(() => import("./pages/AdminDashboard"));

export default function App() {
  const { user, token, authReady, login, logout } = useAuth();
  const [language, setLanguage] = useState("en");
  const [isOffline, setIsOffline] = useState(!navigator.onLine);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const t = translations[language];

  useEffect(() => {
    const onOnline = () => setIsOffline(false);
    const onOffline = () => setIsOffline(true);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, []);

  const renderDashboard = () => {
    if (!authReady) {
      return (
        <div className="mx-auto w-full max-w-7xl px-3">
          <div className="panel h-24 animate-pulse" />
        </div>
      );
    }
    if (!user) return <LoginPage language={language} onLogin={login} />;
    const role = user.role === "user" ? "customer" : user.role;
    if (role === "driver") return <DriverDashboard token={token} language={language} user={user} logout={logout} sidebarOpen={sidebarOpen} setSidebarOpen={setSidebarOpen} />;
    if (role === "admin") return <AdminDashboard token={token} language={language} user={user} logout={logout} sidebarOpen={sidebarOpen} setSidebarOpen={setSidebarOpen} />;
    return <UserDashboard token={token} language={language} user={user} logout={logout} sidebarOpen={sidebarOpen} setSidebarOpen={setSidebarOpen} />;
  };

  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-[700] border-b border-slate-200/70 bg-white/90 backdrop-blur">
        <div className="mx-auto flex w-full max-w-7xl items-center justify-between px-3 py-3">
        <div className="flex items-center gap-2 text-sm font-bold text-slate-800">
          {user ? (
            <button className="grid h-9 w-9 place-items-center rounded-xl bg-slate-100 xl:hidden" onClick={() => setSidebarOpen(true)} title="Open menu">
              <Menu size={18} />
            </button>
          ) : null}
          <span className="grid h-9 w-9 place-items-center rounded-xl bg-brand-700 text-white">R</span>
          {t.appTitle}
        </div>
        <div className="flex items-center gap-2">
          <LanguageToggle language={language} setLanguage={setLanguage} />
          {user ? (
            <>
              <NotificationCenter token={token} />
              <div className="hidden items-center gap-2 rounded-xl bg-slate-100 px-3 py-2 text-sm font-semibold text-slate-700 md:flex">
                <Circle size={10} className="fill-brand-500 text-brand-500" />
                <span className="grid h-7 w-7 place-items-center rounded-full bg-brand-700 text-xs text-white">{user.name?.[0] || "U"}</span>
                <span>{user.name || "Rider"}</span>
                <ChevronDown size={16} />
              </div>
              <button className="btn-secondary min-h-9 px-3 py-1 text-sm" onClick={logout}>
                {t.logout}
              </button>
            </>
          ) : null}
        </div>
        </div>
      </header>
      <ErrorBoundary>
      <Suspense
        fallback={
          <div className="mx-auto w-full max-w-7xl px-3">
            <div className="panel h-24 animate-pulse" />
          </div>
        }
      >
        {isOffline ? (
            <div className="mx-auto mb-3 w-full max-w-7xl px-3">
            <div className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-2 text-sm text-amber-800">
              Offline mode active. You can view cached pages and retry actions once network returns.
            </div>
          </div>
        ) : null}
        {renderDashboard()}
      </Suspense>
      </ErrorBoundary>
    </div>
  );
}
