import mongoose from "mongoose";

const paymentSchema = new mongoose.Schema(
  {
    rideId: { type: mongoose.Schema.Types.ObjectId, ref: "Ride", default: null },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    amount: { type: Number, required: true },
    currency: { type: String, default: "INR" },
    gateway: { type: String, enum: ["mock", "cash", "wallet", "upi"], default: "mock" },
    mockTransactionId: { type: String, index: true },
    status: { type: String, enum: ["created", "paid", "failed"], default: "created" },
    type: { type: String, enum: ["ride_payment", "wallet_topup"], default: "ride_payment" },
    description: { type: String, trim: true }
  },
  { timestamps: true }
);

export const Payment = mongoose.model("Payment", paymentSchema);
