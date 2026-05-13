import express from "express";
import jwt from "jsonwebtoken";
import bcrypt from "bcryptjs";
import rateLimit from "express-rate-limit";
import { body } from "express-validator";
import { User } from "../models/User.js";
import { RefreshToken } from "../models/RefreshToken.js";
import { requireAuth } from "../middleware/auth.js";
import { handleValidation } from "../middleware/validate.js";
import { requestOtpByProvider, verifyOtpByProvider } from "../services/otpService.js";
import { logger } from "../utils/logger.js";
import { buildAuthPayload, hashToken, normalizeRole, signAccessToken } from "../utils/tokens.js";
import { asyncHandler } from "../middleware/asyncHandler.js";

const router = express.Router();

const publicUser = (user) => user.toJSON();
const authRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: { message: "Too many auth attempts. Please try again later." }
});

const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const passwordRegex = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d).{8,}$/;

router.post(
  "/register",
  authRateLimit,
  [
    body("name").trim().isLength({ min: 2, max: 60 }).withMessage("Name must be 2-60 characters"),
    body("email").trim().matches(emailRegex).withMessage("Valid email is required").normalizeEmail(),
    body("password").matches(passwordRegex).withMessage("Password must be at least 8 characters and include uppercase, lowercase, and number"),
    body("phone").optional({ values: "falsy" }).isMobilePhone("any"),
    body("role").optional().isIn(["customer", "driver"]).withMessage("Role must be customer or driver"),
    handleValidation
  ],
  asyncHandler(async (req, res) => {
    const { name, email, password, phone, role = "customer" } = req.body;
    const normalizedRole = normalizeRole(role);
    const safeRole = normalizedRole === "driver" ? "driver" : "customer";
    const existing = await User.findOne({ $or: [{ email }, ...(phone ? [{ phone }] : [])] });
    if (existing) return res.sendError(409, "Account already exists", "Duplicate account");

    const user = await User.create({
      name,
      email,
      ...(phone ? { phone } : {}),
      role: safeRole,
      password
    });
    user.lastLoginAt = new Date();
    await user.save();

    const payload = await buildAuthPayload(user, RefreshToken);
    return res.sendSuccess({ ...payload, user: publicUser(user) }, "Account created successfully", 201);
  })
);

router.post(
  "/login",
  authRateLimit,
  [
    body("email").trim().matches(emailRegex).withMessage("Valid email is required").normalizeEmail(),
    body("password").isString().notEmpty().withMessage("Password is required"),
    handleValidation
  ],
  asyncHandler(async (req, res) => {
    const { email, password } = req.body;
    const user = await User.findOne({ email }).select("+passwordHash");
    if (!user?.passwordHash) return res.sendError(401, "Invalid email or password", "Authentication failed");
    if (user.isBlocked) return res.sendError(403, "Account is blocked", "Access denied");

    const matches = await bcrypt.compare(password, user.passwordHash);
    if (!matches) return res.sendError(401, "Invalid email or password", "Authentication failed");

    user.lastLoginAt = new Date();
    await user.save();
    const payload = await buildAuthPayload(user, RefreshToken);
    return res.sendSuccess({ ...payload, user: publicUser(user) }, "Logged in successfully");
  })
);

router.post(
  "/request-otp",
  authRateLimit,
  [
    body("phone").isMobilePhone("any").withMessage("Valid phone is required"),
    body("recaptchaToken").optional().isString(),
    handleValidation
  ],
  asyncHandler(async (req, res) => {
    const { phone, recaptchaToken } = req.body;
    const result = await requestOtpByProvider({ phone, recaptchaToken });
    const response = {
      channel: "local-ui",
      provider: result.provider,
      devOtp: result.mock && process.env.NODE_ENV !== "production" ? result.otp : undefined,
      sessionInfo: result.sessionInfo
    };
    logger.info("OTP requested", { phone, provider: result.provider });
    return res.sendSuccess(response, "OTP generated");
  })
);

router.post(
  "/verify-otp",
  authRateLimit,
  [
    body("phone").isMobilePhone("any").withMessage("Valid phone is required"),
    body("otp").isLength({ min: 4, max: 8 }).withMessage("Invalid OTP format"),
    body("name").optional().isLength({ min: 2, max: 50 }),
    body("role").optional().isIn(["customer", "driver"]).withMessage("Role must be customer or driver"),
    body("sessionInfo").optional().isString(),
    handleValidation
  ],
  asyncHandler(async (req, res) => {
    const { phone, otp, name, role = "customer", sessionInfo } = req.body;
    const verification = await verifyOtpByProvider({ phone, otp, sessionInfo });
    if (verification.status !== "approved") {
      logger.warn("OTP verification denied", { phone, provider: verification.provider });
      return res.sendError(400, "Invalid or expired OTP", "OTP verification denied");
    }

    const safeRole = normalizeRole(role) === "driver" ? "driver" : "customer";
    let user = await User.findOne({ phone });
    if (!user) {
      user = await User.create({ phone, name: name || "New User", role: safeRole });
    } else {
      if (user.isBlocked) return res.sendError(403, "Account is blocked", "Access denied");
      if (name) user.name = name;
      if (safeRole === "driver" && user.role !== "admin") user.role = "driver";
      user.lastLoginAt = new Date();
      await user.save();
    }

    const payload = await buildAuthPayload(user, RefreshToken);

    logger.info("OTP verified and login success", { userId: user._id.toString(), provider: verification.provider });
    return res.sendSuccess({ ...payload, user: publicUser(user) }, "OTP verified and login successful");
  })
);

router.get(
  "/me",
  requireAuth,
  asyncHandler(async (req, res) => {
    return res.sendSuccess({ user: publicUser(req.user) }, "User authenticated");
  })
);

router.post(
  "/refresh-token",
  [body("refreshToken").isString().notEmpty(), handleValidation],
  asyncHandler(async (req, res) => {
    const { refreshToken } = req.body;
    const payload = jwt.verify(refreshToken, process.env.JWT_REFRESH_SECRET || process.env.JWT_SECRET);
    const stored = await RefreshToken.findOne({ tokenHash: hashToken(refreshToken), revokedAt: null });
    if (!stored || stored.expiresAt.getTime() < Date.now()) {
      return res.sendError(401, "Invalid refresh token", "Token expired or revoked");
    }
    const user = await User.findById(payload.userId);
    if (!user || user.isBlocked) return res.sendError(401, "Invalid refresh token", "User invalid");
    const token = signAccessToken(user);
    return res.sendSuccess({ token }, "Access token refreshed");
  })
);

router.post(
  "/logout",
  [body("refreshToken").isString().notEmpty(), handleValidation],
  asyncHandler(async (req, res) => {
    const { refreshToken } = req.body;
    await RefreshToken.findOneAndUpdate({ tokenHash: hashToken(refreshToken) }, { revokedAt: new Date() });
    return res.sendSuccess({}, "Logged out successfully");
  })
);

export default router;
