import mongoose from "mongoose";
import bcrypt from "bcryptjs";

const userSchema = new mongoose.Schema(
  {
    name: { type: String, trim: true, required: true },
    phone: { type: String, trim: true, sparse: true, unique: true, index: true },
    email: { type: String, trim: true, lowercase: true, sparse: true, unique: true, index: true },
    passwordHash: { type: String, select: false },
    role: {
      type: String,
      enum: ["customer", "user", "driver", "admin"],
      default: "customer"
    },
    isBlocked: { type: Boolean, default: false },
    lastLoginAt: { type: Date, default: null },
    walletBalance: { type: Number, default: 0 }
  },
  { timestamps: true }
);

userSchema.virtual("password").set(function setPassword(password) {
  this._password = password;
});

userSchema.virtual("lastLogin").get(function getLastLogin() {
  return this.lastLoginAt;
});

userSchema.pre("save", async function hashPassword(next) {
  try {
    if (this._password) {
      this.passwordHash = await bcrypt.hash(this._password, 12);
    }
    next();
  } catch (error) {
    next(error);
  }
});

userSchema.set("toJSON", {
  virtuals: true,
  transform: (_doc, ret) => {
    delete ret.passwordHash;
    delete ret._password;
    delete ret.__v;
    if (ret.role === "user") ret.role = "customer";
    return ret;
  }
});

export const User = mongoose.model("User", userSchema);
