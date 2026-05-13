import mongoose from "mongoose";

const rideSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    driverId: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    pickupLocation: { type: String, required: true, trim: true },
    dropLocation: { type: String, required: true, trim: true },
    scheduleAt: { type: Date, default: null },
    vehicleType: { type: String, enum: ["bike", "auto", "cab", "suv", "mini", "sedan"], default: "auto" },
    distanceKm: { type: Number, default: 0 },
    status: {
      type: String,
      enum: ["searching", "accepted", "arrived", "started", "completed", "cancelled", "rejected"],
      default: "searching"
    },
    fare: { type: Number, required: true },
    paymentMode: { type: String, enum: ["cash", "wallet", "upi"], default: "cash" },
    paymentStatus: { type: String, enum: ["pending", "paid"], default: "pending" },
    paymentTransactionId: { type: String, default: null },
    startOtpHash: { type: String, select: false },
    startOtpExpiresAt: { type: Date, default: null },
    startOtpVerifiedAt: { type: Date, default: null },
    startOtpConsumedAt: { type: Date, default: null },
    startOtpAttempts: { type: Number, default: 0 },
    rating: { type: Number, min: 1, max: 5 },
    review: { type: String, trim: true, maxlength: 500 },
    complaint: { type: String, trim: true },
    cancelReason: { type: String, trim: true, maxlength: 300 },
    cancelledBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    statusHistory: [
      {
        status: { type: String, required: true },
        changedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
        changedAt: { type: Date, default: Date.now }
      }
    ],
    pickupGps: {
      lat: { type: Number, default: null },
      lng: { type: Number, default: null }
    },
    dropGps: {
      lat: { type: Number, default: null },
      lng: { type: Number, default: null }
    },
    driverLocation: {
      lat: { type: Number, default: null },
      lng: { type: Number, default: null },
      updatedAt: { type: Date, default: null }
    },
    notifiedDrivers: [{ type: mongoose.Schema.Types.ObjectId, ref: "User" }],
    rejectedDrivers: [{ type: mongoose.Schema.Types.ObjectId, ref: "User" }],
    discount: { type: Number, default: 0 },
    etaMinutes: { type: Number, default: null },
    matchedAt: { type: Date, default: null },
    complaintStatus: { type: String, enum: ["open", "in_review", "resolved"], default: "open" }
  },
  { timestamps: true }
);

rideSchema.index({ status: 1, createdAt: -1 });
rideSchema.index({ driverId: 1, status: 1 });
rideSchema.index({ userId: 1, createdAt: -1 });
rideSchema.index({ scheduleAt: 1, status: 1 });

rideSchema.set("toJSON", {
  transform: (_doc, ret) => {
    delete ret.startOtpHash;
    delete ret.startOtpConsumedAt;
    delete ret.startOtpAttempts;
    delete ret.__v;
    return ret;
  }
});

export const Ride = mongoose.model("Ride", rideSchema);
