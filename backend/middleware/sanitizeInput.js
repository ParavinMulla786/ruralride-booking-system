import sanitizeHtml from "sanitize-html";

const sanitizeValue = (value) => {
  if (Buffer.isBuffer(value)) return value;
  if (typeof value === "string") {
    return sanitizeHtml(value, { allowedTags: [], allowedAttributes: {} }).trim();
  }
  if (Array.isArray(value)) return value.map((item) => sanitizeValue(item));
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([key, val]) => [key, sanitizeValue(val)]));
  }
  return value;
};

export const sanitizeInput = (req, _res, next) => {
  if (req.originalUrl.startsWith("/api/sms/inbound")) return next();
  if (req.body && typeof req.body === "object") req.body = sanitizeValue(req.body);
  if (req.query && typeof req.query === "object") req.query = sanitizeValue(req.query);
  next();
};
