import dotenv from "dotenv";
import { connectDB } from "../config/db.js";
import { User } from "../models/User.js";

dotenv.config();

const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const passwordRegex = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d).{8,}$/;

const [nameArg, emailArg, passwordArg] = process.argv.slice(2);

const name = nameArg || process.env.ADMIN_NAME || "Admin";
const email = (emailArg || process.env.ADMIN_EMAIL || "").trim().toLowerCase();
const password = passwordArg || process.env.ADMIN_PASSWORD || "";

const exitWithMessage = async (message, code = 1) => {
  console.error(message);
  process.exitCode = code;
};

const run = async () => {
  if (!emailRegex.test(email)) {
    await exitWithMessage("Provide a valid admin email. Example: npm run create-admin -- \"Admin\" admin@example.com Password123");
    return;
  }

  if (!passwordRegex.test(password)) {
    await exitWithMessage("Admin password must be at least 8 characters and include uppercase, lowercase, and a number.");
    return;
  }

  await connectDB();

  const existing = await User.findOne({ email }).select("+passwordHash");
  if (existing) {
    existing.name = name || existing.name;
    existing.role = "admin";
    existing.isBlocked = false;
    if (!existing.passwordHash) existing.password = password;
    await existing.save();
    console.log(`Admin account updated: ${email}`);
    return;
  }

  await User.create({
    name,
    email,
    password,
    role: "admin"
  });

  console.log(`Admin account created: ${email}`);
};

run()
  .catch((error) => {
    console.error(error.message || "Failed to create admin account");
    process.exitCode = 1;
  })
  .finally(async () => {
    const { default: mongoose } = await import("mongoose");
    await mongoose.disconnect();
  });
