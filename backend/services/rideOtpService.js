import crypto from "crypto";
import bcrypt from "bcryptjs";
import { Ride } from "../models/Ride.js";
import { sendWhatsAppOtp } from "./whatsappService.js";
import { logger } from "../utils/logger.js";

export const OTP_EXPIRY_MINUTES = 5;
export const MAX_OTP_ATTEMPTS = 3;

const makeOtp = () => String(crypto.randomInt(1000, 1000000)).padStart(6, "0");

export const generateRideOtp = async ({ ride, phone }) => {
  const otp = makeOtp();
  ride.startOtpHash = await bcrypt.hash(otp, 10);
  ride.startOtpExpiresAt = new Date(Date.now() + OTP_EXPIRY_MINUTES * 60 * 1000);
  ride.startOtpAttempts = 0;
  ride.startOtpConsumedAt = null;
  ride.startOtpVerifiedAt = null;
  await ride.save();

  const delivery = await sendWhatsAppOtp({ phone, otp }).catch((error) => ({
    sent: false,
    channel: "fallback",
    reason: error.message
  }));

  if (!delivery.sent) {
    logger.info("Ride OTP fallback", {
      rideId: ride._id.toString(),
      otp,
      reason: delivery.reason
    });
  }

  return {
    otp,
    delivery,
    expiresAt: ride.startOtpExpiresAt
  };
};

export const verifyRideOtp = async ({ rideId, otp }) => {
  const ride = await Ride.findById(rideId).select("+startOtpHash");
  if (!ride) return { ok: false, status: 404, message: "Ride not found" };
  if (ride.startOtpConsumedAt || ride.startOtpVerifiedAt) {
    return { ok: false, status: 400, message: "OTP already used" };
  }
  if (!ride.startOtpHash || !ride.startOtpExpiresAt || ride.startOtpExpiresAt.getTime() < Date.now()) {
    return { ok: false, status: 400, message: "Ride OTP expired" };
  }
  if (ride.startOtpAttempts >= MAX_OTP_ATTEMPTS) {
    return { ok: false, status: 429, message: "Maximum OTP attempts exceeded" };
  }

  const matches = await bcrypt.compare(String(otp), ride.startOtpHash);
  if (!matches) {
    ride.startOtpAttempts += 1;
    await ride.save();
    const remainingAttempts = Math.max(0, MAX_OTP_ATTEMPTS - ride.startOtpAttempts);
    return { ok: false, status: 400, message: "Invalid ride OTP", remainingAttempts };
  }

  ride.startOtpAttempts += 1;
  ride.startOtpVerifiedAt = new Date();
  ride.startOtpConsumedAt = new Date();
  await ride.save();
  return { ok: true, ride };
};

export const findRideForOtp = async (rideId) => Ride.findById(rideId).select("+startOtpHash");
