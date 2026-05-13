import express from "express";
import { requireAuth, requireRole } from "../middleware/auth.js";
import { User } from "../models/User.js";
import { DriverProfile } from "../models/DriverProfile.js";
import { Ride } from "../models/Ride.js";

const router = express.Router();

router.use(requireAuth, requireRole("admin"));

router.get("/dashboard", async (_req, res) => {
  try {
    const [users, drivers, pendingDrivers, activeDrivers, activeRides, completedRides, cancelledRides, rides, complaints, revenueAgg, rideChart] = await Promise.all([
      User.countDocuments({ role: { $in: ["customer", "user"] } }),
      DriverProfile.countDocuments(),
      DriverProfile.countDocuments({ status: "pending" }),
      DriverProfile.countDocuments({ status: "approved", isOnline: true }),
      Ride.countDocuments({ status: { $in: ["searching", "accepted", "arrived", "started"] } }),
      Ride.countDocuments({ status: "completed" }),
      Ride.countDocuments({ status: "cancelled" }),
      Ride.countDocuments(),
      Ride.countDocuments({ complaint: { $exists: true, $ne: "" } }),
      Ride.aggregate([
        { $match: { status: "completed", paymentStatus: "paid" } },
        { $group: { _id: null, revenue: { $sum: "$fare" } } }
      ]),
      Ride.aggregate([
        {
          $group: {
            _id: { $dateToString: { date: "$createdAt", format: "%Y-%m-%d" } },
            rides: { $sum: 1 },
            revenue: { $sum: { $cond: [{ $eq: ["$status", "completed"] }, "$fare", 0] } }
          }
        },
        { $sort: { _id: -1 } },
        { $limit: 14 },
        { $sort: { _id: 1 } }
      ])
    ]);

    return res.json({
      users,
      drivers,
      pendingDrivers,
      activeDrivers,
      activeRides,
      completedRides,
      cancellationRate: rides ? Math.round((cancelledRides / rides) * 100) : 0,
      rides,
      complaints,
      revenue: revenueAgg[0]?.revenue || 0,
      rideChart: rideChart.map((item) => ({ date: item._id, rides: item.rides, revenue: item.revenue }))
    });
  } catch (error) {
    return res.status(500).json({ message: "Failed to load dashboard" });
  }
});

router.get("/drivers", async (_req, res) => {
  try {
    const drivers = await DriverProfile.find()
      .sort({ createdAt: -1 })
      .populate("userId", "name phone role");
    return res.json({ drivers });
  } catch (error) {
    return res.status(500).json({ message: "Failed to load drivers" });
  }
});

router.patch("/drivers/:driverProfileId/status", async (req, res) => {
  try {
    const { status } = req.body;
    if (!["approved", "rejected", "pending"].includes(status)) {
      return res.status(400).json({ message: "Invalid status" });
    }
    const profile =
      (await DriverProfile.findById(req.params.driverProfileId)) ||
      (await DriverProfile.findOne({ userId: req.params.driverProfileId }));
    if (!profile) return res.status(404).json({ message: "Driver profile not found" });
    profile.status = status;
    if (status !== "approved") profile.isOnline = false;
    await profile.save();
    const io = req.app.get("io");
    io.to(`user:${profile.userId.toString()}`).emit("driver:approval", { profile });
    io.to("admins").emit("driver:approval", { profile });
    return res.json({ message: "Driver status updated", profile });
  } catch (error) {
    return res.status(500).json({ message: "Failed to update driver status" });
  }
});

router.get("/rides", async (_req, res) => {
  try {
    const rides = await Ride.find()
      .sort({ createdAt: -1 })
      .populate("userId", "name phone")
      .populate("driverId", "name phone");
    return res.json({ rides });
  } catch (error) {
    return res.status(500).json({ message: "Failed to fetch rides" });
  }
});

router.get("/complaints", async (_req, res) => {
  try {
    const complaints = await Ride.find({ complaint: { $exists: true, $ne: "" } })
      .sort({ createdAt: -1 })
      .populate("userId", "name phone")
      .populate("driverId", "name phone");
    return res.json({ complaints });
  } catch (error) {
    return res.status(500).json({ message: "Failed to fetch complaints" });
  }
});

router.get("/users", async (_req, res) => {
  try {
    const users = await User.find().sort({ createdAt: -1 });
    return res.json({ users });
  } catch (error) {
    return res.status(500).json({ message: "Failed to fetch users" });
  }
});

router.patch("/users/:userId/block", async (req, res) => {
  try {
    const { isBlocked } = req.body;
    const user = await User.findByIdAndUpdate(
      req.params.userId,
      { isBlocked: Boolean(isBlocked) },
      { new: true }
    );
    if (!user) return res.status(404).json({ message: "User not found" });
    return res.json({ message: user.isBlocked ? "User blocked" : "User unblocked", user });
  } catch (_error) {
    return res.status(500).json({ message: "Failed to update user" });
  }
});

router.delete("/users/:userId", async (req, res) => {
  try {
    const user = await User.findById(req.params.userId);
    if (!user) return res.status(404).json({ message: "User not found" });
    if (user.role === "admin") return res.status(403).json({ message: "Admin users cannot be deleted here" });
    await User.deleteOne({ _id: user._id });
    await DriverProfile.deleteOne({ userId: user._id });
    return res.json({ message: "User deleted" });
  } catch (_error) {
    return res.status(500).json({ message: "Failed to delete user" });
  }
});

export default router;
