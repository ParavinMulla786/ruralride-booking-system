import express from "express";
import http from "http";
import { fileURLToPath } from "url";
import { dirname } from "path";
import cors from "cors";
import dotenv from "dotenv";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import compression from "compression";
import morgan from "morgan";
import { connectDB } from "./config/db.js";
import authRoutes from "./routes/authRoutes.js";
import rideRoutes from "./routes/rideRoutes.js";
import driverRoutes from "./routes/driverRoutes.js";
import adminRoutes from "./routes/adminRoutes.js";
import paymentRoutes from "./routes/paymentRoutes.js";
import otpRoutes from "./routes/otpRoutes.js";
import notificationRoutes from "./routes/notificationRoutes.js";
import { sanitizeInput } from "./middleware/sanitizeInput.js";
import { errorHandler, notFoundHandler } from "./middleware/errorHandler.js";
import { logger } from "./utils/logger.js";
import { requireAuth } from "./middleware/auth.js";
import { userRateLimit } from "./middleware/userRateLimit.js";
import { configureSocket } from "./socket.js";
import { apiResponseMiddleware } from "./utils/response.js";



const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

dotenv.config({ path: `${__dirname}/.env` });
const requiredEnv = ["JWT_SECRET", "MONGODB_URI"];
const missingEnv = requiredEnv.filter((key) => !process.env[key]);
if (missingEnv.length) {
  throw new Error(`Missing required environment variables: ${missingEnv.join(", ")}`);
}

if (!process.env.JWT_REFRESH_SECRET) {
  logger.warn("JWT_REFRESH_SECRET is not configured. Refresh tokens will use JWT_SECRET until a dedicated refresh secret is provided.");
}

const app = express();
app.disable("x-powered-by");
const server = http.createServer(app);
const io = configureSocket(server);
app.set("io", io);

const allowedOrigins = (process.env.FRONTEND_ORIGIN || "http://localhost:5173,http://localhost:5174,http://127.0.0.1:5173,http://127.0.0.1:5174")
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);

app.use(
  cors({
    origin(origin, callback) {
      if (!origin || allowedOrigins.includes(origin)) return callback(null, true);
      return callback(new Error("Not allowed by CORS"));
    },
    credentials: true,
    optionsSuccessStatus: 200
  })
);
app.use(helmet({ contentSecurityPolicy: false }));
app.use(
  rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 250,
    standardHeaders: "draft-7"
  })
);
app.use(compression());
app.use(
  morgan("combined", {
    stream: {
      write: (message) => logger.info(message.trim())
    }
  })
);
app.use(express.json({ limit: "200kb" }));
app.use(express.urlencoded({ extended: true }));
app.use(sanitizeInput);
app.use(apiResponseMiddleware);

app.use((err, req, res, next) => {
  if (err instanceof SyntaxError && err.status === 400 && "body" in err) {
    return res.sendError(400, "Malformed JSON payload", "Malformed request body");
  }
  next(err);
});

app.get("/", (_req, res) => {
  res.json({ message: "Rural Ride Booking System API is running" });
});

app.use("/api/auth", authRoutes);
app.use("/api/rides", requireAuth, userRateLimit, rideRoutes);
app.use("/api/driver", requireAuth, userRateLimit, driverRoutes);
app.use("/api/admin", requireAuth, userRateLimit, adminRoutes);
app.use("/api/payments", paymentRoutes);
app.use("/api/notifications", requireAuth, userRateLimit, notificationRoutes);
app.use("/api", otpRoutes);
app.use(notFoundHandler);
app.use(errorHandler);

process.on("unhandledRejection", (reason) => {
  logger.error("Unhandled promise rejection", { reason });
});
process.on("uncaughtException", (error) => {
  logger.error("Uncaught exception", { message: error.message, stack: error.stack });
  process.exit(1);
});

const PORT = process.env.PORT || 5001;
const startServer = async () => {
  await connectDB();
  server.listen(PORT, () => {
    logger.info(`Backend running on http://localhost:${PORT}`);
  });
};

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  startServer();
}

export { app, server, startServer };
