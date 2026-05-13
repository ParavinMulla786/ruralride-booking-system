import jwt from "jsonwebtoken";
import { User } from "../models/User.js";
import { normalizeRole } from "../utils/tokens.js";

export const requireAuth = async (req, res, next) => {
  try {
    const authHeader = req.headers.authorization || "";
    const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : null;

    if (!token) return res.status(401).json({ success: false, message: "Unauthorized", error: "Missing authentication token" });

    const payload = jwt.verify(token, process.env.JWT_SECRET);
    const user = await User.findById(payload.userId);
    if (!user) return res.status(401).json({ success: false, message: "Unauthorized", error: "Invalid authentication token" });
    if (user.isBlocked) return res.status(403).json({ success: false, message: "Account is blocked", error: "Access denied" });

    req.user = user;
    next();
  } catch (error) {
    return res.status(401).json({ success: false, message: "Invalid or expired token", error: error.message || "Token verification failed" });
  }
};

export const requireRole = (...roles) => {
  return (req, res, next) => {
    const allowedRoles = roles.map(normalizeRole);
    const userRole = normalizeRole(req.user?.role);
    if (!req.user || !allowedRoles.includes(userRole)) {
      return res.status(403).json({ message: "Forbidden" });
    }
    next();
  };
};
