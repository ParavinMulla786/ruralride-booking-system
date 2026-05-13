import crypto from "crypto";
import jwt from "jsonwebtoken";

export const ACCESS_TOKEN_TTL = "20m";
export const REFRESH_TOKEN_TTL_DAYS = 30;

export const normalizeRole = (role) => (role === "user" ? "customer" : role);

export const signAccessToken = (user) =>
  jwt.sign(
    { userId: user._id.toString(), role: normalizeRole(user.role), jti: crypto.randomUUID() },
    process.env.JWT_SECRET,
    { expiresIn: ACCESS_TOKEN_TTL }
  );

export const signRefreshToken = (user) =>
  jwt.sign(
    { userId: user._id.toString(), role: normalizeRole(user.role), jti: crypto.randomUUID() },
    process.env.JWT_REFRESH_SECRET || process.env.JWT_SECRET,
    { expiresIn: `${REFRESH_TOKEN_TTL_DAYS}d` }
  );

export const hashToken = (value) => crypto.createHash("sha256").update(value).digest("hex");

export const refreshTokenExpiry = () => new Date(Date.now() + REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000);

export const buildAuthPayload = async (user, RefreshToken) => {
  const token = signAccessToken(user);
  const refreshToken = signRefreshToken(user);
  await RefreshToken.create({
    userId: user._id,
    tokenHash: hashToken(refreshToken),
    expiresAt: refreshTokenExpiry()
  });

  return { token, refreshToken, user };
};
