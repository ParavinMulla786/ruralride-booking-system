import express from "express";
import { body } from "express-validator";
import { requireAuth, requireRole } from "../middleware/auth.js";
import { handleValidation } from "../middleware/validate.js";
import { Ride } from "../models/Ride.js";
import { Payment } from "../models/Payment.js";
import { User } from "../models/User.js";
import { emitRideUpdate } from "../socket.js";
import { logger } from "../utils/logger.js";

const router = express.Router();

router.post(
  "/mock-pay",
  requireAuth,
  requireRole("customer", "user", "driver"),
  [
    body("rideId").isMongoId().withMessage("Valid rideId is required"),
    body("method").optional().isIn(["cash", "wallet", "upi"]),
    handleValidation
  ],
  async (req, res) => {
    try {
      const { rideId, method = "wallet" } = req.body;
      const ride = await Ride.findById(rideId);
      if (!ride) return res.status(404).json({ message: "Ride not found" });
      const isRideCustomer = String(ride.userId) === String(req.user._id);
      const isRideDriver = String(ride.driverId || "") === String(req.user._id);
      if (!isRideCustomer && !(isRideDriver && method === "cash")) {
        return res.status(403).json({ message: "Only the customer can pay online. Assigned drivers can mark cash paid." });
      }
      if (ride.paymentStatus === "paid") return res.json({ message: "Ride is already paid", ride });
      if (ride.status !== "completed") return res.status(409).json({ message: "Complete the ride before marking payment paid" });
      if (method === "wallet") {
        const walletUser = await User.findOneAndUpdate(
          { _id: req.user._id, walletBalance: { $gte: ride.fare } },
          { $inc: { walletBalance: -ride.fare } },
          { new: true }
        );
        if (!walletUser) return res.status(402).json({ message: "Insufficient wallet balance" });
      }

      const mockTransactionId = `mock_${method}_${Date.now()}`;
      await Payment.create({
        rideId: ride._id,
        userId: ride.userId,
        gateway: method === "cash" ? "cash" : method === "upi" ? "upi" : "wallet",
        amount: ride.fare,
        currency: "INR",
        mockTransactionId,
        status: "paid",
        type: "ride_payment",
        description: `${method.toUpperCase()} payment for ride ${ride._id}`
      });

      ride.paymentMode = method;
      ride.paymentStatus = "paid";
      ride.paymentTransactionId = mockTransactionId;
      await ride.save();

      emitRideUpdate(req.app.get("io"), ride, "ride:payment_updated");
      return res.json({ message: "Mock payment marked as paid", ride, transactionId: mockTransactionId });
    } catch (error) {
      logger.error("Failed to mark mock payment", {
        userId: req.user?._id?.toString(),
        rideId: req.body?.rideId,
        message: error.message,
        stack: error.stack
      });
      return res.status(500).json({ message: "Failed to mark mock payment" });
    }
  }
);

router.get("/history", requireAuth, async (req, res) => {
  try {
    const [payments, user] = await Promise.all([
      Payment.find({ userId: req.user._id }).sort({ createdAt: -1 }).limit(80).populate("rideId", "pickupLocation dropLocation fare status"),
      User.findById(req.user._id).select("walletBalance")
    ]);
    return res.json({ payments, walletBalance: user?.walletBalance || 0 });
  } catch (_error) {
    return res.status(500).json({ message: "Failed to fetch payment history" });
  }
});

router.post(
  "/wallet/topup",
  requireAuth,
  requireRole("customer", "user"),
  [body("amount").isFloat({ min: 10, max: 10000 }), handleValidation],
  async (req, res) => {
    try {
      const amount = Math.round(Number(req.body.amount));
      const mockTransactionId = `wallet_upi_${Date.now()}`;
      await Payment.create({
        rideId: null,
        userId: req.user._id,
        gateway: "upi",
        amount,
        currency: "INR",
        mockTransactionId,
        status: "paid",
        type: "wallet_topup",
        description: "Mock UPI wallet top-up"
      });
      const user = await User.findByIdAndUpdate(req.user._id, { $inc: { walletBalance: amount } }, { new: true });
      return res.json({ message: "Wallet topped up", walletBalance: user.walletBalance, transactionId: mockTransactionId });
    } catch (_error) {
      return res.status(500).json({ message: "Failed to top up wallet" });
    }
  }
);

export default router;
