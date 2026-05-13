import { useState } from "react";
import toast from "react-hot-toast";
import { apiRequest } from "../api";
import { translations } from "../i18n";

export default function LoginPage({ language, onLogin }) {
  const t = translations[language];
  const [mode, setMode] = useState("login");
  const [form, setForm] = useState({
    name: "",
    email: "",
    password: "",
    role: "customer"
  });
  const [errors, setErrors] = useState({});
  const [loading, setLoading] = useState(false);

  const update = (field, value) => {
    setForm((prev) => ({ ...prev, [field]: value }));
    setErrors((prev) => ({ ...prev, [field]: "" }));
  };

  const validateForm = () => {
    const nextErrors = {};
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    const passwordRegex = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d).{8,}$/;

    if (mode === "signup" && form.name.trim().length < 2) {
      nextErrors.name = "Name must be at least 2 characters.";
    }
    if (!emailRegex.test(form.email.trim())) {
      nextErrors.email = "Enter a valid email address.";
    }
    if (!form.password.trim()) {
      nextErrors.password = "Password is required.";
    } else if (mode === "signup" && !passwordRegex.test(form.password)) {
      nextErrors.password = "Use 8+ characters with uppercase, lowercase, and a number.";
    }
    if (mode === "signup" && !["customer", "driver"].includes(form.role)) {
      nextErrors.role = "Choose customer or driver.";
    }

    setErrors(nextErrors);
    return Object.keys(nextErrors).length === 0;
  };

  const submit = async (event) => {
    event.preventDefault();
    if (loading) return;
    if (!validateForm()) return;

    try {
      setLoading(true);
      const data = await apiRequest(mode === "signup" ? "/auth/register" : "/auth/login", {
        method: "POST",
        body:
          mode === "signup"
            ? { name: form.name, email: form.email, password: form.password, role: form.role }
            : { email: form.email, password: form.password }
      });
      if (mode === "signup") {
        toast.success(data.message || "Account created");
        onLogin(data);
        return;
      }
      toast.success("Welcome back");
      onLogin(data);
    } catch (error) {
      toast.error(error.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex min-h-[calc(100vh-96px)] items-center justify-center px-4 py-8">
      <div className="w-full max-w-md rounded-2xl border border-slate-100 bg-white p-6 shadow-xl shadow-slate-200/70 transition-all sm:p-8">
        <div className="mb-6 text-center">
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-green-700 text-xl font-bold text-white">
            R
          </div>
          <h1 className="text-2xl font-bold text-slate-900">{t.appTitle}</h1>
          <p className="mt-1 text-sm text-slate-500">Book clean, simple rides in minutes.</p>
        </div>

        <div className="mb-6 grid grid-cols-2 rounded-xl bg-slate-100 p-1">
          <button
            type="button"
            className={`rounded-lg px-4 py-2 text-sm font-semibold transition ${
              mode === "login" ? "bg-white text-green-800 shadow-sm" : "text-slate-500 hover:text-slate-800"
            }`}
            onClick={() => setMode("login")}
          >
            Login
          </button>
          <button
            type="button"
            className={`rounded-lg px-4 py-2 text-sm font-semibold transition ${
              mode === "signup" ? "bg-white text-green-800 shadow-sm" : "text-slate-500 hover:text-slate-800"
            }`}
            onClick={() => setMode("signup")}
          >
            Sign Up
          </button>
        </div>

        <form className="space-y-4" onSubmit={submit}>
          {mode === "signup" ? (
            <>
              <div>
                <label className="mb-1.5 block text-sm font-medium text-slate-700">Name</label>
                <input
                  className="w-full rounded-xl border border-slate-200 px-4 py-3 text-sm outline-none transition placeholder:text-slate-900 caret-black focus:border-green-600 focus:ring-4 focus:ring-green-100"
                  value={form.name}
                  onChange={(event) => update("name", event.target.value)}
                  placeholder="Ram Kumar"
                />
                {errors.name ? <p className="mt-1 text-xs font-medium text-red-600">{errors.name}</p> : null}
              </div>
              <div>
                <label className="mb-1.5 block text-sm font-medium text-slate-700">Role</label>
                <select
                  className="w-full rounded-xl border border-slate-200 px-4 py-3 text-sm outline-none transition focus:border-green-600 focus:ring-4 focus:ring-green-100"
                  value={form.role}
                  onChange={(event) => update("role", event.target.value)}
                >
                  <option value="customer">Customer</option>
                  <option value="driver">Driver</option>
                </select>
                {errors.role ? <p className="mt-1 text-xs font-medium text-red-600">{errors.role}</p> : null}
              </div>
            </>
          ) : null}

          <div>
            <label className="mb-1.5 block text-sm font-medium text-slate-700">Email</label>
            <input
              className="w-full rounded-xl border border-slate-200 px-4 py-3 text-sm outline-none transition placeholder:text-slate-900 caret-black focus:border-green-600 focus:ring-4 focus:ring-green-100"
              type="email"
              value={form.email}
              onChange={(event) => update("email", event.target.value)}
              placeholder="you@example.com"
            />
            {errors.email ? <p className="mt-1 text-xs font-medium text-red-600">{errors.email}</p> : null}
          </div>

          <div>
            <label className="mb-1.5 block text-sm font-medium text-slate-700">Password</label>
            <input
              className="w-full rounded-xl border border-slate-200 px-4 py-3 text-sm outline-none transition placeholder:text-slate-900 caret-black focus:border-green-600 focus:ring-4 focus:ring-green-100"
              type="password"
              value={form.password}
              onChange={(event) => update("password", event.target.value)}
              placeholder="Minimum 8 characters"
            />
            {errors.password ? <p className="mt-1 text-xs font-medium text-red-600">{errors.password}</p> : null}
          </div>

          <button
            disabled={loading}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-green-700 px-4 py-3 text-sm font-bold text-white shadow-lg shadow-green-700/20 transition hover:bg-green-800 focus:outline-none focus:ring-4 focus:ring-green-200 disabled:cursor-not-allowed disabled:opacity-70"
          >
            {loading ? <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white" /> : null}
            {loading ? "Please wait..." : mode === "signup" ? "Sign Up" : "Login"}
          </button>
        </form>

        <p className="mt-5 text-center text-sm text-slate-500">
          {mode === "login" ? "New here?" : "Already have an account?"}{" "}
          <button
            type="button"
            className="font-semibold text-green-700 transition hover:text-green-900"
            onClick={() => setMode(mode === "login" ? "signup" : "login")}
          >
            {mode === "login" ? "Sign up" : "Login"}
          </button>
        </p>
      </div>
    </div>
  );
}
