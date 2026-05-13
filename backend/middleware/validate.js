import { validationResult } from "express-validator";

export const handleValidation = (req, res, next) => {
  const errors = validationResult(req);
  if (errors.isEmpty()) return next();
  const errorMessage = errors
    .array()
    .map((err) => `${err.path}: ${err.msg}`)
    .join(", ");
  return res.status(400).json({
    success: false,
    message: "Validation failed",
    error: errorMessage
  });
};
