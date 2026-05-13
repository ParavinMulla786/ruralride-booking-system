import express from "express";
import { body, param } from "express-validator";
import { requireAuth, requireRole } from "../middleware/auth.js";
import { Ride } from "../models/Ride.js";
import { DriverProfile } from "../models/DriverProfile.js";
import { User } from "../models/User.js";
import { ChatMessage } from "../models/ChatMessage.js";
import { estimateFare, haversineKm } from "../utils/fare.js";
import { handleValidation } from "../middleware/validate.js";
import { emitRideUpdate } from "../socket.js";
import { generateRideOtp, verifyRideOtp } from "../services/rideOtpService.js";
import { createNotification, notifyAdmins } from "../services/notificationService.js";

const router = express.Router();

const ridePopulate = [
  { path: "userId", select: "name phone email" },
  { path: "driverId", select: "name phone email" }
];

const rideIdValidation = [param("rideId").isMongoId().withMessage("Invalid ride id"), handleValidation];

const VEHICLES = ["bike", "auto", "cab", "suv", "mini", "sedan"];
const ACTIVE_STATUSES = ["searching", "accepted", "arrived", "started"];

const addStatus = (ride, status, userId) => {
  ride.status = status;
  ride.statusHistory.push({ status, changedBy: userId });
};

const loadRide = async (rideId) => Ride.findById(rideId).select("+startOtpHash").populate(ridePopulate);

const canAccessRide = (ride, user) =>
  String(ride.userId?._id || ride.userId) === String(user._id) ||
  String(ride.driverId?._id || ride.driverId) === String(user._id) ||
  user.role === "admin";

const emit = (req, ride, event) => emitRideUpdate(req.app.get("io"), ride, event);

const hasGps = (point) => Number.isFinite(Number(point?.lat)) && Number.isFinite(Number(point?.lng));

const driverDistanceKm = (profile, pickupGps) => {
  const coords = profile.currentLocation?.coordinates;
  if (!hasGps(pickupGps) || !coords?.length) return 999;
  return haversineKm({ lat: coords[1], lng: coords[0] }, pickupGps) || 999;
};

const findNearbyDriverProfiles = async ({ pickupGps, vehicleType, exclude = [] }) => {
  const query = {
    status: "approved",
    isOnline: true,
    userId: { $nin: exclude },
    ...(vehicleType ? { $or: [{ "vehicle.type": vehicleType }, { "vehicle.type": { $exists: false } }] } : {})
  };

  if (hasGps(pickupGps)) {
    query.currentLocation = {
      $near: {
        $geometry: { type: "Point", coordinates: [Number(pickupGps.lng), Number(pickupGps.lat)] },
        $maxDistance: 10000
      }
    };
  }

  const profiles = await DriverProfile.find(query).limit(12).populate("userId", "name phone email");
  return profiles.sort((a, b) => {
    const distanceScore = driverDistanceKm(a, pickupGps) - driverDistanceKm(b, pickupGps);
    const acceptance = (profile) => (profile.totalRideRequests ? profile.acceptedRideRequests / profile.totalRideRequests : 0.72);
    const completion = (profile) => (profile.acceptedRideRequests ? profile.completedRides / profile.acceptedRideRequests : 0.8);
    const onlineMinutes = (profile) => profile.onlineSince ? Math.min(180, (Date.now() - new Date(profile.onlineSince).getTime()) / 60000) : 0;
    const lastAssignedPenalty = (profile) => profile.lastAssignedAt ? Math.max(0, 90 - ((Date.now() - new Date(profile.lastAssignedAt).getTime()) / 60000)) / 90 : 0;
    const score = (profile) =>
      driverDistanceKm(profile, pickupGps) * 6 -
      (profile.ratingAverage || 4) * 2 -
      acceptance(profile) * 4 -
      completion(profile) * 3 -
      onlineMinutes * 0.015 +
      lastAssignedPenalty * 5;
    if (Math.abs(distanceScore) > 0.2) return score(a) - score(b);
    return score(a) - score(b);
  });
};

const assignNearestDriver = async (ride) => {
  const drivers = await findNearbyDriverProfiles({
    pickupGps: ride.pickupGps,
    vehicleType: ride.vehicleType,
    exclude: [...(ride.rejectedDrivers || []), ...(ride.notifiedDrivers || [])]
  });
  const chosenProfile = drivers[0] || null;
  if (!chosenProfile) return { ride, chosenProfile: null, drivers };
  ride.driverId = chosenProfile.userId?._id || chosenProfile.userId;
  ride.notifiedDrivers = [...(ride.notifiedDrivers || []), ride.driverId];
  ride.matchedAt = new Date();
  await ride.save();
  await DriverProfile.updateOne(
    { _id: chosenProfile._id },
    { $inc: { totalRideRequests: 1 }, $set: { lastAssignedAt: new Date() } }
  );
  return { ride, chosenProfile, drivers };
};

const notifyRide = async (req, ride, title, message, event, type = "ride") => {
  const io = req.app.get("io");
  if (ride.userId?._id || ride.userId) {
    await createNotification(io, {
      userId: ride.userId?._id || ride.userId,
      role: "customer",
      title,
      message,
      type,
      rideId: ride._id
    });
  }
  if (ride.driverId?._id || ride.driverId) {
    await createNotification(io, {
      userId: ride.driverId?._id || ride.driverId,
      role: "driver",
      title,
      message,
      type,
      rideId: ride._id
    });
  }
  emit(req, ride, event);
};

const scheduleRideTimeout = (req, rideId, driverId) => {
  const io = req.app.get("io");
  setTimeout(async () => {
    const ride = await Ride.findById(rideId);
    if (!ride || ride.status !== "searching" || String(ride.driverId) !== String(driverId)) return;
    ride.rejectedDrivers = [...(ride.rejectedDrivers || []), driverId];
    ride.driverId = null;
    const reassigned = await assignNearestDriver(ride);
    const populated = await loadRide(ride._id);
    emitRideUpdate(io, populated, reassigned.chosenProfile ? "ride:requested" : "ride:requested");
    if (reassigned.chosenProfile) {
      io.to(`user:${String(reassigned.chosenProfile.userId?._id || reassigned.chosenProfile.userId)}`).emit("ride:requested", { ride: populated });
      await createNotification(io, {
        userId: reassigned.chosenProfile.userId?._id || reassigned.chosenProfile.userId,
        role: "driver",
        title: "New ride request",
        message: `${populated.pickupLocation} to ${populated.dropLocation}`,
        type: "ride",
        rideId: populated._id
      });
    }
  }, Number(process.env.RIDE_REQUEST_TIMEOUT_MS || 45000));
};

router.post(
  "/estimate-fare",
  [
    body("pickupLocation").isString().isLength({ min: 2, max: 120 }),
    body("dropLocation").isString().isLength({ min: 2, max: 120 }),
    body("vehicleType").optional().isIn(VEHICLES),
    body("pickupGps.lat").optional().isFloat({ min: -90, max: 90 }),
    body("pickupGps.lng").optional().isFloat({ min: -180, max: 180 }),
    body("dropGps.lat").optional().isFloat({ min: -90, max: 90 }),
    body("dropGps.lng").optional().isFloat({ min: -180, max: 180 }),
    handleValidation
  ],
  (req, res) => {
    const { pickupLocation, dropLocation, vehicleType, pickupGps, dropGps } = req.body;
    const result = estimateFare(pickupLocation, dropLocation, { vehicleType, pickupGps, dropGps });
    return res.json(result);
  }
);

router.post(
  "/request",
  requireRole("customer", "user"),
  [
    body("pickupLocation").isString().isLength({ min: 2, max: 120 }),
    body("dropLocation").isString().isLength({ min: 2, max: 120 }),
    body("vehicleType").optional().isIn(VEHICLES),
    body("scheduleAt").optional({ values: "falsy" }).isISO8601(),
    body("paymentMode").optional().isIn(["cash", "wallet", "upi"]),
    body("pickupGps.lat").optional().isFloat({ min: -90, max: 90 }),
    body("pickupGps.lng").optional().isFloat({ min: -180, max: 180 }),
    body("dropGps.lat").optional().isFloat({ min: -90, max: 90 }),
    body("dropGps.lng").optional().isFloat({ min: -180, max: 180 }),
    handleValidation
  ],
  async (req, res) => {
    try {
      const {
        pickupLocation,
        dropLocation,
        scheduleAt,
        paymentMode = "cash",
        vehicleType = "auto",
        pickupGps,
        dropGps
      } = req.body;

      const nearbyDrivers = await findNearbyDriverProfiles({ pickupGps, vehicleType });
      const chosenProfile = nearbyDrivers[0] || null;
      const fareResult = estimateFare(pickupLocation, dropLocation, { vehicleType, pickupGps, dropGps });
      let ride = await Ride.create({
        userId: req.user._id,
        driverId: chosenProfile?.userId?._id || chosenProfile?.userId,
        pickupLocation,
        dropLocation,
        vehicleType,
        distanceKm: fareResult.distanceKm,
        etaMinutes: fareResult.etaMinutes,
        discount: fareResult.discount,
        scheduleAt: scheduleAt ? new Date(scheduleAt) : null,
        paymentMode,
        fare: fareResult.fare,
        paymentStatus: "pending",
        pickupGps: pickupGps || undefined,
        dropGps: dropGps || undefined,
        notifiedDrivers: chosenProfile ? [chosenProfile.userId?._id || chosenProfile.userId] : [],
        matchedAt: chosenProfile ? new Date() : null,
        status: "searching",
        statusHistory: [{ status: "searching", changedBy: req.user._id }]
      });

      const otpResult = await generateRideOtp({ ride, phone: req.user.phone });
      if (chosenProfile) {
        await DriverProfile.updateOne(
          { _id: chosenProfile._id },
          { $inc: { totalRideRequests: 1 }, $set: { lastAssignedAt: new Date() } }
        );
      }
      ride = await loadRide(ride._id);
      emit(req, ride, "ride:requested");
      if (chosenProfile) {
        req.app.get("io").to(`user:${String(chosenProfile.userId?._id || chosenProfile.userId)}`).emit("ride:requested", { ride });
        scheduleRideTimeout(req, ride._id, chosenProfile.userId?._id || chosenProfile.userId);
        await createNotification(req.app.get("io"), {
          userId: chosenProfile.userId?._id || chosenProfile.userId,
          role: "driver",
          title: "New ride request",
          message: `${pickupLocation} to ${dropLocation}`,
          type: "ride",
          rideId: ride._id
        });
      } else {
        req.app.get("io").to("drivers:online").emit("ride:requested", { ride });
      }
      await createNotification(req.app.get("io"), {
        userId: req.user._id,
        role: "customer",
        title: chosenProfile ? "Driver request sent" : "Searching for drivers",
        message: chosenProfile ? "A nearby driver has been notified." : "We are looking for an approved online driver.",
        type: "ride",
        rideId: ride._id
      });
      const response = {
        message: chosenProfile ? "Ride requested and nearby driver notified" : "Ride requested, searching for drivers",
        ride,
        nearbyDrivers: nearbyDrivers.length,
        startOtp: otpResult.delivery.sent && process.env.NODE_ENV === "production" ? undefined : otpResult.otp,
        otpDelivery: otpResult.delivery,
        otpExpiresAt: otpResult.expiresAt
      };
      return res.status(201).json(response);
    } catch (error) {
      return res.status(500).json({ message: "Failed to request ride" });
    }
  }
);

router.get("/my-rides", async (req, res) => {
  try {
    const query = req.user.role === "driver" ? { driverId: req.user._id } : { userId: req.user._id };
    const rides = await Ride.find(query).sort({ createdAt: -1 }).populate(ridePopulate);
    return res.json({ rides });
  } catch (_error) {
    return res.status(500).json({ message: "Failed to fetch rides" });
  }
});

router.patch("/:rideId/accept", rideIdValidation, requireRole("driver"), async (req, res) => {
  try {
    const ride = await loadRide(req.params.rideId);
    if (!ride) return res.status(404).json({ message: "Ride not found" });
    if (ride.status !== "searching") return res.status(409).json({ message: "Ride cannot be accepted now" });
    const profile = await DriverProfile.findOne({ userId: req.user._id });
    if (!profile || profile.status !== "approved" || !profile.isOnline) {
      return res.status(403).json({ message: "Only approved online drivers can accept rides" });
    }
    const assignedDriverId = ride.driverId?._id || ride.driverId;
    if (assignedDriverId && String(assignedDriverId) !== String(req.user._id)) {
      return res.status(403).json({ message: "This ride is not assigned to you" });
    }
    if (!assignedDriverId) {
      if (ride.rejectedDrivers?.some((driverId) => String(driverId) === String(req.user._id))) {
        return res.status(403).json({ message: "You already rejected this ride" });
      }
      if (ride.vehicleType && profile.vehicle?.type && ride.vehicleType !== profile.vehicle.type) {
        return res.status(403).json({ message: "This ride needs a different vehicle type" });
      }
      ride.driverId = req.user._id;
      ride.notifiedDrivers = [...(ride.notifiedDrivers || []), req.user._id];
      ride.matchedAt = new Date();
    }
    addStatus(ride, "accepted", req.user._id);
    await ride.save();
    await DriverProfile.updateOne({ userId: req.user._id }, { $inc: { acceptedRideRequests: 1 } });
    await notifyRide(req, ride, "Ride accepted", "Your driver accepted the ride.", "ride:accepted");
    return res.json({ message: "Ride accepted", ride });
  } catch (_error) {
    return res.status(500).json({ message: "Failed to accept ride" });
  }
});

router.patch("/:rideId/reject", rideIdValidation, requireRole("driver"), async (req, res) => {
  try {
    const ride = await loadRide(req.params.rideId);
    if (!ride) return res.status(404).json({ message: "Ride not found" });
    if (String(ride.driverId?._id || ride.driverId) !== String(req.user._id)) return res.status(403).json({ message: "This ride is not assigned to you" });
    ride.driverId = null;
    ride.rejectedDrivers = [...(ride.rejectedDrivers || []), req.user._id];
    await DriverProfile.updateOne({ userId: req.user._id }, { $inc: { rejectedRideRequests: 1 } });
    addStatus(ride, "searching", req.user._id);
    const reassigned = await assignNearestDriver(ride);
    const rideToSave = reassigned.ride;
    await rideToSave.save();
    const populated = await loadRide(rideToSave._id);
    emit(req, populated, reassigned.chosenProfile ? "ride:requested" : "ride:rejected");
    if (reassigned.chosenProfile) {
      req.app.get("io").to(`user:${String(reassigned.chosenProfile.userId?._id || reassigned.chosenProfile.userId)}`).emit("ride:requested", { ride: populated });
      scheduleRideTimeout(req, populated._id, reassigned.chosenProfile.userId?._id || reassigned.chosenProfile.userId);
    }
    return res.json({ message: reassigned.chosenProfile ? "Ride reassigned" : "Ride returned to searching", ride: populated });
  } catch (_error) {
    return res.status(500).json({ message: "Failed to reject ride" });
  }
});

router.patch("/:rideId/arrived", rideIdValidation, requireRole("driver"), async (req, res) => {
  try {
    const ride = await loadRide(req.params.rideId);
    if (!ride) return res.status(404).json({ message: "Ride not found" });
    if (String(ride.driverId?._id || ride.driverId) !== String(req.user._id)) return res.status(403).json({ message: "This ride is not assigned to you" });
    if (ride.status !== "accepted") return res.status(409).json({ message: "Ride must be accepted before arrival" });
    addStatus(ride, "arrived", req.user._id);
    await ride.save();
    await notifyRide(req, ride, "Driver arrived", "Your driver is waiting at pickup.", "ride:arrived");
    return res.json({ message: "Driver arrived", ride });
  } catch (_error) {
    return res.status(500).json({ message: "Failed to update arrival" });
  }
});

router.patch(
  "/:rideId/start",
  rideIdValidation,
  requireRole("driver"),
  [body("otp").isLength({ min: 4, max: 8 }).withMessage("Valid OTP is required"), handleValidation],
  async (req, res) => {
    try {
      const ride = await loadRide(req.params.rideId);
      if (!ride) return res.status(404).json({ message: "Ride not found" });
      if (String(ride.driverId?._id || ride.driverId) !== String(req.user._id)) return res.status(403).json({ message: "This ride is not assigned to you" });
      if (ride.status !== "arrived") return res.status(409).json({ message: "Mark arrival before starting ride" });
      const verification = await verifyRideOtp({ rideId: ride._id, otp: req.body.otp });
      if (!verification.ok) {
        return res.status(verification.status).json({
          message: verification.message,
          remainingAttempts: verification.remainingAttempts
        });
      }
      const verifiedRide = verification.ride;
      addStatus(verifiedRide, "started", req.user._id);
      await verifiedRide.save();
      const populatedRide = await Ride.findById(verifiedRide._id).populate(ridePopulate);
      await notifyRide(req, populatedRide, "Ride started", "OTP verified. Your ride has started.", "ride:started", "otp");
      return res.json({ message: "Ride started", ride: populatedRide });
    } catch (_error) {
      return res.status(500).json({ message: "Failed to start ride" });
    }
  }
);

router.patch("/:rideId/complete", rideIdValidation, requireRole("driver"), async (req, res) => {
  try {
    const ride = await loadRide(req.params.rideId);
    if (!ride) return res.status(404).json({ message: "Ride not found" });
    if (String(ride.driverId?._id || ride.driverId) !== String(req.user._id)) return res.status(403).json({ message: "This ride is not assigned to you" });
    if (ride.status !== "started") return res.status(409).json({ message: "Ride must be started before completion" });
    addStatus(ride, "completed", req.user._id);
    if (ride.paymentMode === "cash") ride.paymentStatus = "paid";
    await ride.save();

    await DriverProfile.findOneAndUpdate(
      { userId: req.user._id },
      { $inc: { dailyEarnings: ride.fare || 0, completedRides: 1 }, $set: { lastRideCompletedAt: new Date() } }
    );
    await notifyRide(req, ride, "Ride completed", "Payment received and trip completed.", "ride:completed", "payment");
    return res.json({ message: "Ride completed", ride });
  } catch (_error) {
    return res.status(500).json({ message: "Failed to complete ride" });
  }
});

router.patch(
  "/:rideId/cancel",
  rideIdValidation,
  [body("reason").isString().isLength({ min: 3, max: 300 }), handleValidation],
  async (req, res) => {
    try {
      const ride = await loadRide(req.params.rideId);
      if (!ride) return res.status(404).json({ message: "Ride not found" });
      if (!canAccessRide(ride, req.user)) return res.status(403).json({ message: "Forbidden" });
      if (["completed", "cancelled"].includes(ride.status)) return res.status(409).json({ message: "Ride cannot be cancelled now" });
      ride.cancelReason = req.body.reason;
      ride.cancelledBy = req.user._id;
      addStatus(ride, "cancelled", req.user._id);
      await ride.save();
      await notifyRide(req, ride, "Ride cancelled", req.body.reason, "ride:cancelled");
      return res.json({ message: "Ride cancelled", ride });
    } catch (_error) {
      return res.status(500).json({ message: "Failed to cancel ride" });
    }
  }
);

router.patch(
  "/:rideId/rating",
  rideIdValidation,
  requireRole("customer", "user"),
  [
    body("rating").isInt({ min: 1, max: 5 }).withMessage("Rating must be between 1 and 5"),
    body("review").optional({ values: "falsy" }).isLength({ max: 500 }),
    handleValidation
  ],
  async (req, res) => {
    try {
      const ride = await loadRide(req.params.rideId);
      if (!ride) return res.status(404).json({ message: "Ride not found" });
      if (String(ride.userId?._id) !== String(req.user._id)) return res.status(403).json({ message: "This ride does not belong to you" });
      if (ride.status !== "completed") return res.status(409).json({ message: "Only completed rides can be rated" });
      ride.rating = Number(req.body.rating);
      ride.review = req.body.review || "";
      await ride.save();
      emit(req, ride, "ride:rated");
      return res.json({ message: "Rating submitted", ride });
    } catch (_error) {
      return res.status(500).json({ message: "Failed to submit rating" });
    }
  }
);

router.post(
  "/:rideId/complaint",
  rideIdValidation,
  requireRole("customer", "user"),
  [body("complaint").isString().isLength({ min: 5, max: 1000 }).withMessage("Complaint must be 5-1000 characters"), handleValidation],
  async (req, res) => {
  try {
    const { complaint } = req.body;
    const ride = await loadRide(req.params.rideId);
    if (!ride) return res.status(404).json({ message: "Ride not found" });
    if (String(ride.userId?._id) !== String(req.user._id)) return res.status(403).json({ message: "This ride does not belong to you" });
    ride.complaint = complaint || "";
    await ride.save();
    emit(req, ride, "ride:complaint");
    await notifyAdmins(req.app.get("io"), {
      title: "New complaint",
      message: complaint || "Complaint submitted",
      type: "complaint",
      rideId: ride._id
    });
    return res.json({ message: "Complaint submitted", ride });
  } catch (_error) {
    return res.status(500).json({ message: "Failed to submit complaint" });
  }
});

router.get("/:rideId/chat", rideIdValidation, async (req, res) => {
  try {
    const ride = await loadRide(req.params.rideId);
    if (!ride) return res.status(404).json({ message: "Ride not found" });
    if (!canAccessRide(ride, req.user)) return res.status(403).json({ message: "Forbidden" });
    const messages = await ChatMessage.find({ rideId: ride._id })
      .sort({ createdAt: 1 })
      .populate("senderId", "name role")
      .populate("recipientId", "name role");
    return res.json({ messages });
  } catch (_error) {
    return res.status(500).json({ message: "Failed to fetch chat" });
  }
});

router.post(
  "/:rideId/chat",
  rideIdValidation,
  [
    body("text").optional({ values: "falsy" }).isLength({ max: 1000 }),
    body("imageUrl").optional({ values: "falsy" }).isURL({ require_protocol: false }),
    handleValidation
  ],
  async (req, res) => {
    try {
      const ride = await loadRide(req.params.rideId);
      if (!ride) return res.status(404).json({ message: "Ride not found" });
      if (!canAccessRide(ride, req.user)) return res.status(403).json({ message: "Forbidden" });
      if (!req.body.text && !req.body.imageUrl) return res.status(400).json({ message: "Message text or image is required" });
      const customerId = ride.userId?._id || ride.userId;
      const driverId = ride.driverId?._id || ride.driverId;
      const recipientId = String(req.user._id) === String(customerId) ? driverId : customerId;
      if (!recipientId) return res.status(409).json({ message: "Chat starts after a driver is assigned" });
      const message = await ChatMessage.create({
        rideId: ride._id,
        senderId: req.user._id,
        recipientId,
        text: req.body.text || "",
        imageUrl: req.body.imageUrl || "",
        readBy: [req.user._id]
      });
      const populated = await ChatMessage.findById(message._id).populate("senderId", "name role").populate("recipientId", "name role");
      req.app.get("io").to(`ride:${ride._id}`).emit("chat:message", { rideId: ride._id, message: populated });
      return res.status(201).json({ message: populated });
    } catch (_error) {
      return res.status(500).json({ message: "Failed to send chat message" });
    }
  }
);

router.get("/driver/:driverUserId/contact", requireAuth, async (req, res) => {
  try {
    const driver = await User.findById(req.params.driverUserId).select("name phone email");
    if (!driver || driver.role !== "driver") return res.status(404).json({ message: "Driver not found" });
    return res.json({ driver });
  } catch (_error) {
    return res.status(500).json({ message: "Failed to fetch driver contact" });
  }
});

export default router;
