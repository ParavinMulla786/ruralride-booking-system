import express from "express";
import { body } from "express-validator";
import { requireAuth, requireRole } from "../middleware/auth.js";
import { handleValidation } from "../middleware/validate.js";
import { Ride } from "../models/Ride.js";
import { generateRideOtp, verifyRideOtp } from "../services/rideOtpService.js";
import { emitRideUpdate } from "../socket.js";

const router = express.Router();

const canAccessRide = (ride, user) =>
  String(ride.userId?._id || ride.userId) === String(user._id) ||
  String(ride.driverId?._id || ride.driverId) === String(user._id) ||
  user.role === "admin";

router.post(
  "/generate-otp",
  requireAuth,
  requireRole("customer", "user", "driver"),
  [
    body("rideId").isMongoId().withMessage("Valid rideId is required"),
    body("phone").optional({ values: "falsy" }).isMobilePhone("any"),
    handleValidation
  ],
  async (req, res) => {
    try {
      const ride = await Ride.findById(req.body.rideId).populate("userId", "phone").populate("driverId", "phone");
      if (!ride) return res.status(404).json({ message: "Ride not found" });
      if (!canAccessRide(ride, req.user)) return res.status(403).json({ message: "Forbidden" });
      if (!["accepted", "arrived"].includes(ride.status)) {
        return res.status(409).json({ message: "OTP can be generated only after driver assignment" });
      }

      const targetPhone = req.body.phone || ride.userId?.phone || req.user.phone;
      const result = await generateRideOtp({ ride, phone: targetPhone });
      const response = {
        message: result.delivery.sent ? "OTP sent on WhatsApp" : "OTP generated. WhatsApp fallback active.",
        delivery: result.delivery,
        expiresAt: result.expiresAt
      };
      if (!result.delivery.sent || process.env.NODE_ENV !== "production") response.otp = result.otp;
      return res.json(response);
    } catch (_error) {
      return res.status(500).json({ message: "Failed to generate OTP" });
    }
  }
);

router.post(
  "/verify-otp",
  requireAuth,
  requireRole("driver"),
  [
    body("rideId").isMongoId().withMessage("Valid rideId is required"),
    body("otp").isLength({ min: 4, max: 6 }).withMessage("Valid OTP is required"),
    handleValidation
  ],
  async (req, res) => {
    try {
      const ride = await Ride.findById(req.body.rideId).select("+startOtpHash");
      if (!ride) return res.status(404).json({ message: "Ride not found" });
      if (String(ride.driverId) !== String(req.user._id)) {
        return res.status(403).json({ message: "This ride is not assigned to you" });
      }

      const result = await verifyRideOtp({ rideId: ride._id, otp: req.body.otp });
      if (!result.ok) {
        return res.status(result.status).json({
          message: result.message,
          remainingAttempts: result.remainingAttempts
        });
      }

      const updatedRide = await Ride.findById(ride._id).populate("userId", "name phone email").populate("driverId", "name phone email");
      emitRideUpdate(req.app.get("io"), updatedRide, "ride:otp_verified");
      return res.json({ message: "OTP verified", ride: updatedRide });
    } catch (_error) {
      return res.status(500).json({ message: "Failed to verify OTP" });
    }
  }
);

export default router;
