import mongoose from "mongoose";
import { logger } from "../utils/logger.js";

const MAX_RETRIES = 5;
const RETRY_DELAY_MS = 2000;

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export const connectDB = async () => {
  if (!process.env.MONGODB_URI) {
    throw new Error("MONGODB_URI is required");
  }

  for (let attempt = 1; attempt <= MAX_RETRIES; attempt += 1) {
    try {
      await mongoose.connect(process.env.MONGODB_URI);
      logger.info("MongoDB connected");
      return;
    } catch (error) {
      logger.error("MongoDB connection failed", { attempt, message: error.message });
      if (attempt === MAX_RETRIES) {
        logger.error("MongoDB connection retries exhausted");
        process.exit(1);
      }
      await wait(RETRY_DELAY_MS * attempt);
    }
  }
};
