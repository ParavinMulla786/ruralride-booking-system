import { logger } from "../utils/logger.js";

export const notFoundHandler = (req, res) => {
  return res.status(404).json({
    success: false,
    message: `Route not found: ${req.originalUrl}`,
    error: `Route not found: ${req.originalUrl}`
  });
};

export const errorHandler = (err, req, res, _next) => {
  logger.error("Unhandled server error", {
    path: req.originalUrl,
    method: req.method,
    message: err.message,
    stack: err.stack
  });
  const statusCode = err.statusCode || 500;
  const message = statusCode === 500 ? "Internal server error" : err.message || "An error occurred";
  const error = process.env.NODE_ENV === "production" ? message : err.message || message;
  return res.status(statusCode).json({ success: false, message, error });
};
