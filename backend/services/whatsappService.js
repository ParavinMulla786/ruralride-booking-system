import qrcode from "qrcode-terminal";
import { logger } from "../utils/logger.js";

let client;
let ready = false;
let initializing = false;

const normalizeWhatsAppNumber = (phone = "") => {
  const digits = String(phone).replace(/\D/g, "");
  if (!digits) return null;
  return `${digits}@c.us`;
};

export const isWhatsAppEnabled = () => process.env.WHATSAPP_OTP_ENABLED === "true";

export const initWhatsApp = async () => {
  if (!isWhatsAppEnabled()) return { ready: false, reason: "disabled" };
  if (ready) return { ready: true };
  if (initializing) return { ready: false, reason: "initializing" };

  initializing = true;
  try {
    const { Client, LocalAuth } = await import("whatsapp-web.js");
    client = new Client({
      authStrategy: new LocalAuth({ clientId: "rural-ride-otp" }),
      puppeteer: {
        headless: true,
        args: ["--no-sandbox", "--disable-setuid-sandbox"]
      }
    });

    client.on("qr", (qr) => {
      logger.info("WhatsApp OTP QR received. Scan it in the terminal session.");
      qrcode.generate(qr, { small: true });
    });
    client.on("ready", () => {
      ready = true;
      initializing = false;
      logger.info("WhatsApp OTP client ready");
    });
    client.on("auth_failure", (message) => {
      ready = false;
      initializing = false;
      logger.warn("WhatsApp OTP auth failed", { message });
    });
    client.on("disconnected", (reason) => {
      ready = false;
      initializing = false;
      logger.warn("WhatsApp OTP disconnected", { reason });
      setTimeout(() => {
        initWhatsApp().catch((error) => logger.warn("WhatsApp OTP reconnect failed", { message: error.message }));
      }, 5000);
    });

    await client.initialize();
    return { ready };
  } catch (error) {
    ready = false;
    initializing = false;
    logger.warn("WhatsApp OTP initialization failed", { message: error.message });
    return { ready: false, reason: error.message };
  }
};

export const sendWhatsAppOtp = async ({ phone, otp }) => {
  const chatId = normalizeWhatsAppNumber(phone);
  if (!chatId) return { sent: false, channel: "fallback", reason: "missing_phone" };

  const status = await initWhatsApp();
  if (!status.ready || !client) {
    return { sent: false, channel: "fallback", reason: status.reason || "not_ready" };
  }

  await client.sendMessage(chatId, `Your Rural Ride OTP is ${otp}. Do not share this OTP with anyone.`);
  return { sent: true, channel: "whatsapp" };
};
