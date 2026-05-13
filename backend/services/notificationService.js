import { Notification } from "../models/Notification.js";
import { User } from "../models/User.js";
import { normalizeRole } from "../utils/tokens.js";

export const createNotification = async (io, { userId, role, title, message, type = "system", rideId = null }) => {
  if (!userId) return null;
  const notification = await Notification.create({
    userId,
    role: normalizeRole(role),
    title,
    message,
    type,
    rideId
  });
  io?.to(`user:${userId.toString()}`).emit("notification:new", { notification });
  return notification;
};

export const notifyAdmins = async (io, payload) => {
  const admins = await User.find({ role: "admin", isBlocked: false }).select("_id role");
  await Promise.all(
    admins.map((admin) =>
      createNotification(io, {
        ...payload,
        userId: admin._id,
        role: "admin"
      })
    )
  );
};
