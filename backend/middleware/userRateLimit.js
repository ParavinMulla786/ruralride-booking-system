import { logger } from "../utils/logger.js";

const store = new Map();
const WINDOW_MS = 60 * 1000;
const MAX_REQUESTS = 100;

setInterval(() => {
  const now = Date.now();
  for (const [key, bucket] of store.entries()) {
    if (now - bucket.start > WINDOW_MS * 2) store.delete(key);
  }
}, WINDOW_MS).unref?.();

export const userRateLimit = (req, res, next) => {
  const key = req.user?._id?.toString();
  if (!key) return next();

  const now = Date.now();
  const bucket = store.get(key) || { count: 0, start: now };
  if (now - bucket.start > WINDOW_MS) {
    bucket.count = 0;
    bucket.start = now;
  }
  bucket.count += 1;
  store.set(key, bucket);

  if (bucket.count > MAX_REQUESTS) {
    logger.warn("User rate limit exceeded", { userId: key, path: req.originalUrl });
    return res.status(429).json({ message: "Too many requests for this account. Please retry later." });
  }
  next();
};
