import { AnimatePresence, motion } from "framer-motion";
import { LogOut, X } from "lucide-react";

export default function DashboardSidebar({ items, active, onSelect, user, logout, open, onClose, dark = false }) {
  const panel = (
    <motion.aside
      initial={{ x: -280, opacity: 0 }}
      animate={{ x: 0, opacity: 1 }}
      exit={{ x: -280, opacity: 0 }}
      transition={{ type: "spring", stiffness: 280, damping: 28 }}
      className={`h-full w-72 overflow-y-auto border-r p-4 shadow-xl xl:sticky xl:top-20 xl:h-[calc(100vh-96px)] xl:w-auto xl:rounded-xl xl:border xl:shadow-sm ${
        dark ? "border-slate-800 bg-slate-900 text-slate-100" : "border-slate-200 bg-white text-slate-800"
      }`}
    >
      <div className="mb-5 flex items-center justify-between border-b border-slate-200/50 pb-4">
        <div className="flex items-center gap-3">
          <span className="grid h-11 w-11 place-items-center rounded-xl bg-brand-700 font-bold text-white">{user?.name?.[0] || "R"}</span>
          <div>
            <p className="font-bold">{user?.name || "Rural Ride"}</p>
            <p className={`text-xs ${dark ? "text-slate-400" : "text-slate-500"}`}>Online - synced</p>
          </div>
        </div>
        <button className="xl:hidden" onClick={onClose} title="Close sidebar">
          <X size={20} />
        </button>
      </div>
      <nav className="space-y-1">
        {items.map(({ label, icon: Icon }) => (
          <button
            key={label}
            className={`flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left text-sm font-semibold transition hover:translate-x-1 ${
              active === label
                ? "bg-brand-50 text-brand-900"
                : dark
                  ? "text-slate-300 hover:bg-slate-800"
                  : "text-slate-600 hover:bg-slate-50"
            }`}
            onClick={() => {
              onSelect(label);
              onClose?.();
            }}
          >
            <Icon size={18} /> {label}
          </button>
        ))}
        {logout ? (
          <button className={`flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left text-sm font-semibold ${dark ? "text-slate-300 hover:bg-slate-800" : "text-slate-600 hover:bg-slate-50"}`} onClick={logout}>
            <LogOut size={18} /> Logout
          </button>
        ) : null}
      </nav>
    </motion.aside>
  );

  return (
    <>
      <div className="hidden xl:block">{panel}</div>
      <AnimatePresence>
        {open ? (
          <motion.div className="fixed inset-0 z-[850] bg-slate-950/50 xl:hidden" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose}>
            <div onClick={(event) => event.stopPropagation()}>{panel}</div>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </>
  );
}
