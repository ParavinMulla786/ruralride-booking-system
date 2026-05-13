import { io } from "socket.io-client";

const API_BASE = import.meta.env.VITE_API_URL || import.meta.env.VITE_API_BASE_URL;
const SOCKET_BASE = (import.meta.env.VITE_SOCKET_URL || API_BASE?.replace(/\/api$/, "") || "http://localhost:5001").replace(/\/api\/?$/, "");

let socket;

export const getSocket = (token) => {
  if (!token) return null;
  if (socket?.connected && socket.auth?.token === token) return socket;
  if (socket) socket.disconnect();
  socket = io(SOCKET_BASE, {
    auth: { token },
    transports: ["websocket", "polling"],
    reconnection: true,
    reconnectionAttempts: Infinity,
    reconnectionDelay: 600,
    reconnectionDelayMax: 4000
  });
  socket.on("connect_error", (error) => {
    if (error.message === "Unauthorized") {
      socket.io.opts.reconnection = false;
      window.dispatchEvent(new CustomEvent("rr:auth-expired"));
    }
  });
  return socket;
};

export const closeSocket = () => {
  if (socket) socket.disconnect();
  socket = null;
};
