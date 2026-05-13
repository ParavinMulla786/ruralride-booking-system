import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Bell, CheckCheck } from "lucide-react";
import toast from "react-hot-toast";
import { apiRequest } from "../api";
import { getSocket } from "../socket";

export default function NotificationCenter({ token }) {
  const [open, setOpen] = useState(false);
  const [notifications, setNotifications] = useState([]);
  const [unread, setUnread] = useState(0);

  const load = async () => {
    if (!token) return;
    const data = await apiRequest("/notifications", { token });
    setNotifications(data.notifications || []);
    setUnread(data.unread || 0);
  };

  useEffect(() => {
    load().catch(() => {});
  }, [token]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const socket = getSocket(token);
    if (!socket) return undefined;
    const onNew = ({ notification }) => {
      setNotifications((current) => [notification, ...current].slice(0, 40));
      setUnread((current) => current + 1);
      toast(notification.title);
    };
    socket.on("notification:new", onNew);
    return () => socket.off("notification:new", onNew);
  }, [token]);

  const markAllRead = async () => {
    await apiRequest("/notifications/read-all", { method: "PATCH", token });
    setNotifications((current) => current.map((item) => ({ ...item, readAt: item.readAt || new Date().toISOString() })));
    setUnread(0);
  };

  return (
    <div className="relative">
      <button className="relative grid h-10 w-10 place-items-center rounded-xl bg-slate-100 text-slate-700" title="Notifications" onClick={() => setOpen((value) => !value)}>
        <Bell size={18} />
        {unread ? <span className="absolute -right-1 -top-1 grid h-5 min-w-5 place-items-center rounded-full bg-brand-700 px-1 text-[10px] font-bold text-white">{unread}</span> : null}
      </button>
      <AnimatePresence>
        {open ? (
          <motion.div
            initial={{ opacity: 0, y: 8, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8, scale: 0.98 }}
            className="absolute right-0 top-12 z-[900] w-[min(360px,calc(100vw-24px))] overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-slate-100 p-3">
              <p className="font-bold">Notifications</p>
              <button className="flex items-center gap-1 text-xs font-semibold text-brand-700" onClick={markAllRead}>
                <CheckCheck size={15} /> Mark read
              </button>
            </div>
            <div className="max-h-96 overflow-y-auto">
              {!notifications.length ? <p className="p-4 text-sm text-slate-500">No notifications yet.</p> : null}
              {notifications.map((item) => (
                <div key={item._id} className={`border-b border-slate-100 p-3 ${item.readAt ? "bg-white" : "bg-brand-50"}`}>
                  <p className="text-sm font-bold text-slate-900">{item.title}</p>
                  <p className="mt-1 text-sm text-slate-600">{item.message}</p>
                  <p className="mt-1 text-xs text-slate-400">{new Date(item.createdAt).toLocaleString()}</p>
                </div>
              ))}
            </div>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}
