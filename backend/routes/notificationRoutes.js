import express from "express";
import { Notification } from "../models/Notification.js";

const router = express.Router();

router.get("/", async (req, res) => {
  try {
    const notifications = await Notification.find({ userId: req.user._id }).sort({ createdAt: -1 }).limit(40);
    const unread = await Notification.countDocuments({ userId: req.user._id, readAt: null });
    return res.json({ notifications, unread });
  } catch (_error) {
    return res.status(500).json({ message: "Failed to fetch notifications" });
  }
});

router.patch("/:notificationId/read", async (req, res) => {
  try {
    const notification = await Notification.findOneAndUpdate(
      { _id: req.params.notificationId, userId: req.user._id },
      { readAt: new Date() },
      { new: true }
    );
    if (!notification) return res.status(404).json({ message: "Notification not found" });
    return res.json({ notification });
  } catch (_error) {
    return res.status(500).json({ message: "Failed to update notification" });
  }
});

router.patch("/read-all", async (req, res) => {
  try {
    await Notification.updateMany({ userId: req.user._id, readAt: null }, { readAt: new Date() });
    return res.json({ message: "Notifications marked read" });
  } catch (_error) {
    return res.status(500).json({ message: "Failed to update notifications" });
  }
});

export default router;
