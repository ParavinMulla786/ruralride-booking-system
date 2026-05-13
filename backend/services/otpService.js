import crypto from "crypto";
import { Otp } from "../models/Otp.js";

const hashOtp = (otp) => crypto.createHash("sha256").update(otp).digest("hex");
const generateOtp = () => String(crypto.randomInt(100000, 1000000));

export const requestOtpByProvider = async ({ phone }) => {
  const otp = generateOtp();
  await Otp.updateMany({ phone, consumed: false }, { consumed: true });
  await Otp.create({
    phone,
    code: hashOtp(otp),
    expiresAt: new Date(Date.now() + 10 * 60 * 1000)
  });
  return { provider: "local", mock: true, otp };
};

export const verifyOtpByProvider = async ({ phone, otp }) => {
  const record = await Otp.findOne({
    phone,
    consumed: false,
    expiresAt: { $gt: new Date() }
  }).sort({ createdAt: -1 });

  if (!record || record.code !== hashOtp(otp)) {
    return { provider: "local", mock: true, status: "denied" };
  }

  record.consumed = true;
  await record.save();
  return { provider: "local", mock: true, status: "approved" };
};
