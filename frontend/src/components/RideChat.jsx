import { useEffect, useMemo, useRef, useState } from "react";
import { ImagePlus, Send } from "lucide-react";
import { motion } from "framer-motion";
import toast from "react-hot-toast";
import { apiRequest } from "../api";
import { getSocket } from "../socket";

export default function RideChat({ ride, token, user }) {
  const [messages, setMessages] = useState([]);
  const [text, setText] = useState("");
  const [imageUrl, setImageUrl] = useState("");
  const [typing, setTyping] = useState("");
  const [sending, setSending] = useState(false);
  const bottomRef = useRef(null);
  const rideId = ride?._id;

  const canChat = useMemo(() => rideId && ride?.driverId, [ride?.driverId, rideId]);

  useEffect(() => {
    if (!canChat) return undefined;
    let active = true;
    apiRequest(`/rides/${rideId}/chat`, { token })
      .then((data) => active && setMessages(data.messages || []))
      .catch((error) => toast.error(error.message));
    return () => {
      active = false;
    };
  }, [canChat, rideId, token]);

  useEffect(() => {
    if (!canChat) return undefined;
    const socket = getSocket(token);
    const onMessage = ({ rideId: incomingRideId, message }) => {
      if (incomingRideId !== rideId) return;
      setMessages((current) => (current.some((item) => item._id === message._id) ? current : [...current, message]));
      socket?.emit("chat:read", { rideId });
    };
    const onTyping = ({ rideId: incomingRideId, userId, name, isTyping }) => {
      if (incomingRideId !== rideId || userId === user?._id) return;
      setTyping(isTyping ? `${name || "Rider"} is typing` : "");
    };
    socket?.emit("ride:join", rideId);
    socket?.emit("chat:read", { rideId });
    socket?.on("chat:message", onMessage);
    socket?.on("chat:typing", onTyping);
    return () => {
      socket?.off("chat:message", onMessage);
      socket?.off("chat:typing", onTyping);
    };
  }, [canChat, rideId, token, user?._id]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages.length]);

  const send = async () => {
    if (!text.trim() && !imageUrl.trim()) return;
    try {
      setSending(true);
      const data = await apiRequest(`/rides/${rideId}/chat`, {
        method: "POST",
        token,
        body: { text: text.trim(), imageUrl: imageUrl.trim() }
      });
      setMessages((current) => [...current, data.message]);
      setText("");
      setImageUrl("");
      getSocket(token)?.emit("chat:typing", { rideId, isTyping: false });
    } catch (error) {
      toast.error(error.message);
    } finally {
      setSending(false);
    }
  };

  if (!canChat) return null;

  return (
    <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="mt-3 rounded-lg border border-slate-200 bg-white p-3">
      <div className="mb-2 flex items-center justify-between">
        <p className="text-sm font-bold text-slate-900">Ride chat</p>
        <span className="text-xs font-semibold text-brand-700">{typing}</span>
      </div>
      <div className="max-h-56 space-y-2 overflow-y-auto pr-1">
        {messages.map((message) => {
          const mine = String(message.senderId?._id || message.senderId) === String(user?._id);
          return (
            <div key={message._id} className={`flex ${mine ? "justify-end" : "justify-start"}`}>
              <div className={`max-w-[82%] rounded-lg px-3 py-2 text-sm ${mine ? "bg-brand-700 text-white" : "bg-slate-100 text-slate-800"}`}>
                {message.text ? <p>{message.text}</p> : null}
                {message.imageUrl ? <img className="mt-2 max-h-32 rounded-md object-cover" src={message.imageUrl} alt="Shared ride chat attachment" /> : null}
                <p className={`mt-1 text-[10px] ${mine ? "text-brand-50" : "text-slate-500"}`}>
                  {new Date(message.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                </p>
              </div>
            </div>
          );
        })}
        <div ref={bottomRef} />
      </div>
      <div className="mt-3 grid gap-2">
        <input
          className="field py-2 text-sm"
          value={imageUrl}
          onChange={(event) => setImageUrl(event.target.value)}
          placeholder="Image URL"
        />
        <div className="flex gap-2">
          <input
            className="field py-2 text-sm"
            value={text}
            onChange={(event) => {
              setText(event.target.value);
              getSocket(token)?.emit("chat:typing", { rideId, isTyping: Boolean(event.target.value) });
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter") send();
            }}
            placeholder="Message driver"
          />
          <button className="btn-secondary min-h-10 px-3" type="button" onClick={() => setImageUrl(imageUrl ? "" : "https://")}>
            <ImagePlus size={17} />
          </button>
          <button className="btn-primary min-h-10 px-3" disabled={sending} type="button" onClick={send}>
            <Send size={17} />
          </button>
        </div>
      </div>
    </motion.div>
  );
}
