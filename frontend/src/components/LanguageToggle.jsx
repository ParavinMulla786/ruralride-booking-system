export default function LanguageToggle({ language, setLanguage }) {
  return (
    <div className="flex rounded-xl border border-slate-300 bg-white p-1">
      <button
        className={`min-h-9 rounded-lg px-3 text-sm font-semibold ${language === "en" ? "bg-brand-700 text-white" : "text-slate-700"}`}
        onClick={() => setLanguage("en")}
      >
        EN
      </button>
      <button
        className={`min-h-9 rounded-lg px-3 text-sm font-semibold ${language === "hi" ? "bg-brand-700 text-white" : "text-slate-700"}`}
        onClick={() => setLanguage("hi")}
      >
        हिंदी
      </button>
    </div>
  );
}
