import mongoose from "mongoose";

const locationSchema = new mongoose.Schema(
  {
    type: {
      type: String,
      enum: ["Point"],
      required: true
    },
    coordinates: {
      type: [Number],
      required: true
    }
  },
  { _id: false }
);

const driverProfileSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, unique: true },
    vehicleDetails: { type: String, required: true },
    phone: { type: String, trim: true },
    photoUrl: { type: String, trim: true },
    vehicleImageUrl: { type: String, trim: true },
    vehicle: {
      model: { type: String, trim: true },
      number: { type: String, trim: true, uppercase: true },
      type: { type: String, enum: ["bike", "auto", "cab", "suv", "mini", "sedan"], default: "auto" }
    },
    license: { type: String, required: true },
    licenseFile: {
      name: { type: String, trim: true },
      type: { type: String, trim: true },
      size: { type: Number },
      dataUrl: { type: String }
    },
    status: { type: String, enum: ["approved", "pending", "rejected"], default: "pending" },
    isOnline: { type: Boolean, default: false },
    currentLocation: { type: locationSchema, default: undefined },
    lastLocationAt: { type: Date, default: null },
    dailyEarnings: { type: Number, default: 0 },
    ratingAverage: { type: Number, default: 0 },
    ratingCount: { type: Number, default: 0 },
    totalRideRequests: { type: Number, default: 0 },
    acceptedRideRequests: { type: Number, default: 0 },
    rejectedRideRequests: { type: Number, default: 0 },
    completedRides: { type: Number, default: 0 },
    onlineSince: { type: Date, default: null },
    lastAssignedAt: { type: Date, default: null },
    lastRideCompletedAt: { type: Date, default: null }
  },
  { timestamps: true }
);

driverProfileSchema.index({ status: 1, isOnline: 1 });
driverProfileSchema.index({ currentLocation: "2dsphere" });

export const DriverProfile = mongoose.model("DriverProfile", driverProfileSchema);
