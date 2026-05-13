export const apiResponseMiddleware = (req, res, next) => {
  const originalJson = res.json.bind(res);

  res.sendSuccess = (data = {}, message = "Success", status = 200) => {
    res.status(status);
    return originalJson({ success: true, message, data });
  };

  res.sendError = (status = 500, message = "Internal server error", error = null) => {
    res.status(status);
    return originalJson({ success: false, message, error: error || message });
  };

  res.json = (body) => {
    if (body && typeof body === "object" && Object.prototype.hasOwnProperty.call(body, "success")) {
      return originalJson(body);
    }

    const statusCode = res.statusCode >= 400 ? res.statusCode : 200;
    const message = body && typeof body === "object" && typeof body.message === "string" ? body.message : "";
    const data = body && typeof body === "object" ? { ...body } : body;

    if (data && typeof data === "object") {
      delete data.message;
      delete data.error;
    }

    if (statusCode >= 400) {
      const error = body && typeof body === "object" && typeof body.error === "string" ? body.error : message || "An error occurred";
      return originalJson({ success: false, message: message || error, error });
    }

    return originalJson({ success: true, message, data });
  };

  next();
};
