import jwt from "jsonwebtoken";
import { Server } from "socket.io";
import { User } from "./models/User.js";
import { DriverProfile } from "./models/DriverProfile.js";
import { Ride } from "./models/Ride.js";
import { ChatMessage } from "./models/ChatMessage.js";
import { normalizeRole } from "./utils/tokens.js";
import { logger } from "./utils/logger.js";

export const configureSocket = (httpServer) => {
  const allowedOrigins = (process.env.FRONTEND_ORIGIN || "http://localhost:5173,http://localhost:5174,http://127.0.0.1:5173,http://127.0.0.1:5174")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);
  const io = new Server(httpServer, {
    cors: {
      origin: allowedOrigins,
      methods: ["GET", "POST", "PATCH", "PUT", "DELETE", "OPTIONS"]
    }
  });

  io.use(async (socket, next) => {
    try {
      const token = socket.handshake.auth?.token;
      if (!token) return next(new Error("Unauthorized"));
      const payload = jwt.verify(token, process.env.JWT_SECRET);
      const user = await User.findById(payload.userId);
      if (!user || user.isBlocked) return next(new Error("Unauthorized"));
      socket.user = user;
      return next();
    } catch (_error) {
      return next(new Error("Unauthorized"));
    }
  });

  io.on("connection", (socket) => {
    const role = normalizeRole(socket.user.role);
    const userRoom = `user:${socket.user._id.toString()}`;
    socket.join(userRoom);
    if (role === "admin") socket.join("admins");

    const canAccessRide = (ride) =>
      String(ride.userId) === String(socket.user._id) ||
      String(ride.driverId) === String(socket.user._id) ||
      role === "admin";

    socket.on("ride:join", async (rideId) => {
      if (!rideId) return;
      const ride = await Ride.findById(rideId).select("userId driverId").lean().catch(() => null);
      if (!ride || !canAccessRide(ride)) return;
      socket.join(`ride:${rideId}`);
    });

    socket.on("chat:typing", async ({ rideId, isTyping }) => {
      if (!rideId) return;
      const ride = await Ride.findById(rideId).select("userId driverId").catch(() => null);
      if (!ride) return;
      if (!canAccessRide(ride)) return;
      socket.to(`ride:${rideId}`).emit("chat:typing", {
        rideId,
        userId: socket.user._id.toString(),
        name: socket.user.name,
        isTyping: Boolean(isTyping)
      });
    });

    socket.on("chat:read", async ({ rideId }) => {
      if (!rideId) return;
      await ChatMessage.updateMany(
        { rideId, readBy: { $ne: socket.user._id } },
        { $addToSet: { readBy: socket.user._id } }
      ).catch(() => {});
      socket.to(`ride:${rideId}`).emit("chat:read", {
        rideId,
        userId: socket.user._id.toString(),
        at: new Date().toISOString()
      });
    });

    socket.on("driver:online", () => {
      if (role === "driver") {
        socket.join("drivers:online");
        DriverProfile.updateOne({ userId: socket.user._id }, { $set: { onlineSince: new Date(), isOnline: true } }).catch(() => {});
        io.to("admins").emit("driver:online", { driverId: socket.user._id.toString() });
      }
    });

    socket.on("driver:offline", () => {
      if (role === "driver") {
        socket.leave("drivers:online");
        DriverProfile.updateOne({ userId: socket.user._id }, { $set: { onlineSince: null, isOnline: false } }).catch(() => {});
        io.to("admins").emit("driver:offline", { driverId: socket.user._id.toString() });
      }
    });

    socket.on("driver:location", async ({ rideId, location }) => {
      if (role !== "driver" || !Number.isFinite(Number(location?.lat)) || !Number.isFinite(Number(location?.lng))) return;
      const coords = {
        lat: Number(location.lat),
        lng: Number(location.lng)
      };
      await DriverProfile.findOneAndUpdate(
        { userId: socket.user._id },
        {
          currentLocation: { type: "Point", coordinates: [coords.lng, coords.lat] },
          lastLocationAt: new Date()
        }
      ).catch(() => {});
      if (rideId) {
        const ride = await Ride.findOneAndUpdate(
          {
            _id: rideId,
            driverId: socket.user._id,
            status: { $in: ["accepted", "arrived", "started"] }
          },
          { driverLocation: { ...coords, updatedAt: new Date() } },
          { new: true }
        )
          .select("_id")
          .lean()
          .catch(() => null);
        if (!ride) return;
      }
      const payload = {
        rideId,
        driverId: socket.user._id.toString(),
        location: coords,
        at: new Date().toISOString()
      };
      if (rideId) socket.to(`ride:${rideId}`).emit("driver:location", payload);
      io.to("admins").emit("driver:location", payload);
    });

    socket.on("disconnect", () => {
      if (role === "driver") {
        setTimeout(async () => {
          const activeSockets = await io.in(userRoom).fetchSockets().catch(() => []);
          if (activeSockets.length === 0) {
            await DriverProfile.updateOne(
              { userId: socket.user._id },
              { $set: { onlineSince: null, isOnline: false } }
            ).catch(() => {});
          }
        }, 1000);
      }
      logger.info("Socket disconnected", { userId: socket.user._id.toString() });
    });
  });

  return io;
};

export const emitRideUpdate = (io, ride, event = "ride:updated") => {
  if (!io || !ride) return;
  const rideId = ride._id.toString();
  io.to(`ride:${rideId}`).emit(event, { ride });
  if (ride.userId) io.to(`user:${ride.userId.toString()}`).emit(event, { ride });
  if (ride.driverId) io.to(`user:${ride.driverId.toString()}`).emit(event, { ride });
  io.to("admins").emit(event, { ride });
};
