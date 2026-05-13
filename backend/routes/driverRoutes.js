import express from "express";
import { body, query } from "express-validator";
import { requireAuth, requireRole } from "../middleware/auth.js";
import { DriverProfile } from "../models/DriverProfile.js";
import { Ride } from "../models/Ride.js";
import { handleValidation } from "../middleware/validate.js";
import { notifyAdmins } from "../services/notificationService.js";
import { logger } from "../utils/logger.js";

const router = express.Router();

router.post(
  "/profile",
  requireAuth,
  requireRole("driver"),
  [
    body("vehicleDetails").optional({ values: "falsy" }).isLength({ min: 3, max: 160 }).withMessage("Vehicle details must be 3-160 characters"),
    body("vehicle.model").optional({ values: "falsy" }).isLength({ max: 80 }).withMessage("Vehicle model must be 80 characters or less"),
    body("vehicle.number").optional({ values: "falsy" }).isLength({ min: 4, max: 20 }).withMessage("Vehicle number must be 4-20 characters"),
    body("phone").optional({ values: "falsy" }).isMobilePhone("any").withMessage("Phone number is invalid"),
    body("photoUrl").optional({ values: "falsy" }).isURL({ require_protocol: false }).withMessage("Driver photo URL is invalid"),
    body("vehicleImageUrl").optional({ values: "falsy" }).isURL({ require_protocol: false }).withMessage("Vehicle image URL is invalid"),
    body("vehicle.type").optional().isIn(["bike", "auto", "cab", "suv", "mini", "sedan"]).withMessage("Vehicle type is invalid"),
    body("license").isLength({ min: 4, max: 60 }).withMessage("License number must be 4-60 characters"),
    body("licenseFile.dataUrl").optional({ values: "falsy" }).isLength({ max: 600000 }).withMessage("License file must be under 600 KB"),
    handleValidation
  ],
  async (req, res) => {
  try {
    const { vehicle = {}, license, licenseFile, phone, photoUrl, vehicleImageUrl } = req.body;
    const vehicleDetails =
      req.body.vehicleDetails ||
      [vehicle.type, vehicle.model, vehicle.number].filter(Boolean).join(" ").trim();
    if (!vehicleDetails || !license) {
      return res.status(400).json({ message: "Vehicle details and license are required" });
    }

    const existing = await DriverProfile.findOne({ userId: req.user._id });
    if (existing) {
      existing.vehicleDetails = vehicleDetails;
      existing.vehicle = {
        model: vehicle.model || existing.vehicle?.model,
        number: vehicle.number || existing.vehicle?.number,
        type: vehicle.type || existing.vehicle?.type || "auto"
      };
      existing.license = license;
      existing.phone = phone || existing.phone;
      existing.photoUrl = photoUrl || existing.photoUrl;
      existing.vehicleImageUrl = vehicleImageUrl || existing.vehicleImageUrl;
      if (licenseFile?.dataUrl) existing.licenseFile = licenseFile;
      existing.status = "pending";
      await existing.save();
      await notifyAdmins(req.app.get("io"), {
        title: "Driver approval pending",
        message: `${req.user.name || "Driver"} updated vehicle documents.`,
        type: "driver"
      });
      return res.json({ message: "Driver profile updated and submitted for approval", profile: existing });
    }

    const profilePayload = {
      userId: req.user._id,
      vehicleDetails,
      vehicle: {
        model: vehicle.model,
        number: vehicle.number,
        type: vehicle.type || "auto"
      },
      license,
      status: "pending"
    };
    if (licenseFile?.dataUrl) profilePayload.licenseFile = licenseFile;
    if (phone) profilePayload.phone = phone;
    if (photoUrl) profilePayload.photoUrl = photoUrl;
    if (vehicleImageUrl) profilePayload.vehicleImageUrl = vehicleImageUrl;

    const profile = await DriverProfile.create(profilePayload);
    await notifyAdmins(req.app.get("io"), {
      title: "Driver approval pending",
      message: `${req.user.name || "Driver"} submitted vehicle documents.`,
      type: "driver"
    });
    return res.status(201).json({ message: "Driver profile submitted for approval", profile });
  } catch (error) {
    logger.error("Failed to save driver profile", {
      userId: req.user?._id?.toString(),
      message: error.message,
      stack: error.stack
    });
    return res.status(500).json({ message: "Failed to save driver profile" });
  }
});

router.get("/profile", requireAuth, requireRole("driver"), async (req, res) => {
  try {
    const profile = await DriverProfile.findOne({ userId: req.user._id });
    return res.json({ profile });
  } catch (error) {
    return res.status(500).json({ message: "Failed to fetch profile" });
  }
});

router.patch("/availability", requireAuth, requireRole("driver"), async (req, res) => {
  try {
    const { isOnline, lat, lng } = req.body;
    const profile = await DriverProfile.findOne({ userId: req.user._id });
    if (!profile) return res.status(404).json({ message: "Driver profile not found" });
    if (profile.status !== "approved") return res.status(403).json({ message: "Admin approval pending" });
    profile.isOnline = Boolean(isOnline);
    profile.onlineSince = profile.isOnline ? profile.onlineSince || new Date() : null;
    if (profile.isOnline && Number.isFinite(Number(lat)) && Number.isFinite(Number(lng))) {
      profile.currentLocation = { type: "Point", coordinates: [Number(lng), Number(lat)] };
      profile.lastLocationAt = new Date();
    }
    await profile.save();
    const io = req.app.get("io");
    const event = profile.isOnline ? "driver:online" : "driver:offline";
    io.to(`user:${req.user._id}`).emit(event, { profile });
    io.to("admins").emit(event, { profile });
    return res.json({ message: "Availability updated", profile });
  } catch (error) {
    return res.status(500).json({ message: "Failed to update availability" });
  }
});

router.patch(
  "/location",
  requireAuth,
  requireRole("driver"),
  [
    body("lat").isFloat({ min: -90, max: 90 }),
    body("lng").isFloat({ min: -180, max: 180 }),
    body("rideId").optional({ values: "falsy" }).isMongoId(),
    handleValidation
  ],
  async (req, res) => {
    try {
      const { lat, lng, rideId } = req.body;
      const coords = { lat: Number(lat), lng: Number(lng) };
      const profile = await DriverProfile.findOneAndUpdate(
        { userId: req.user._id },
        {
          currentLocation: { type: "Point", coordinates: [coords.lng, coords.lat] },
          lastLocationAt: new Date()
        },
        { new: true }
      );
      if (!profile) return res.status(404).json({ message: "Driver profile not found" });
      if (rideId) {
        const ride = await Ride.findOneAndUpdate(
          { _id: rideId, driverId: req.user._id, status: { $in: ["accepted", "arrived", "started"] } },
          { driverLocation: { ...coords, updatedAt: new Date() } },
          { new: true }
        );
        if (ride) {
          req.app.get("io").to(`ride:${rideId}`).emit("driver:location", {
            rideId,
            driverId: req.user._id.toString(),
            location: coords,
            at: new Date().toISOString()
          });
        }
      }
      return res.json({ message: "Location updated", profile });
    } catch (_error) {
      return res.status(500).json({ message: "Failed to update location" });
    }
  }
);

router.get("/requests", requireAuth, requireRole("driver"), async (req, res) => {
  try {
    const profile = await DriverProfile.findOne({ userId: req.user._id }).lean();
    const vehicleType = profile?.vehicle?.type;
    const canSeeOpenRequests = profile?.status === "approved" && profile?.isOnline;
    const openRequestQuery = canSeeOpenRequests
      ? {
          driverId: null,
          status: "searching",
          rejectedDrivers: { $ne: req.user._id },
          ...(vehicleType ? { vehicleType } : {})
        }
      : null;
    const query = {
      $or: [
        { driverId: req.user._id, status: { $in: ["searching", "accepted", "arrived", "started"] } },
        ...(openRequestQuery ? [openRequestQuery] : [])
      ]
    };
    const rides = await Ride.find(query)
      .sort({ createdAt: -1 })
      .populate("userId", "name phone email")
      .populate("driverId", "name phone email");
    return res.json({ rides });
  } catch (_error) {
    return res.status(500).json({ message: "Failed to fetch ride requests" });
  }
});

router.get(
  "/nearby",
  requireAuth,
  [
    query("lat").isFloat({ min: -90, max: 90 }),
    query("lng").isFloat({ min: -180, max: 180 }),
    query("vehicleType").optional({ values: "falsy" }).isIn(["bike", "auto", "cab", "suv", "mini", "sedan"]),
    handleValidation
  ],
  async (req, res) => {
    try {
      const { lat, lng, vehicleType } = req.query;
      const drivers = await DriverProfile.find({
        status: "approved",
        isOnline: true,
        ...(vehicleType ? { $or: [{ "vehicle.type": vehicleType }, { "vehicle.type": { $exists: false } }] } : {}),
        currentLocation: {
          $near: {
            $geometry: { type: "Point", coordinates: [Number(lng), Number(lat)] },
            $maxDistance: 12000
          }
        }
      })
        .limit(12)
        .populate("userId", "name phone");
      return res.json({ drivers });
    } catch (_error) {
      return res.status(500).json({ message: "Failed to fetch nearby drivers" });
    }
  }
);

router.get("/earnings", requireAuth, requireRole("driver"), async (req, res) => {
  try {
    const rides = await Ride.find({ driverId: req.user._id, status: "completed" }).sort({ createdAt: -1 });
    const total = rides.reduce((sum, r) => sum + (r.fare || 0), 0);
    const now = new Date();
    const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const startOfWeek = new Date(startOfDay);
    startOfWeek.setDate(startOfDay.getDate() - startOfDay.getDay());
    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
    const sumSince = (date) => rides.filter((r) => r.updatedAt >= date).reduce((sum, r) => sum + (r.fare || 0), 0);
    return res.json({
      total,
      daily: sumSince(startOfDay),
      weekly: sumSince(startOfWeek),
      monthly: sumSince(startOfMonth),
      rides
    });
  } catch (error) {
    return res.status(500).json({ message: "Failed to fetch earnings" });
  }
});

export default router;
