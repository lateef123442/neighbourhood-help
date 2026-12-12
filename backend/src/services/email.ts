import nodemailer from "nodemailer";
import { env } from "../config/env.js";

export function emailDeliveryConfigured(): boolean {
  return env.SMTP_URL.trim().length > 0;
}

export async function sendVerificationEmail(email: string, name: string, token: string): Promise<void> {
  if (!emailDeliveryConfigured()) throw new Error("Email delivery is not configured.");
  const transporter = nodemailer.createTransport(env.SMTP_URL);
  await transporter.sendMail({
    from: env.SMTP_FROM,
    to: email,
    subject: "Verify your Neighbourhood Help account",
    text: `Hello ${name},\n\nYour Neighbourhood Help verification code is:\n\n${token}\n\nThis code expires in 30 minutes. If you did not create this account, you can ignore this email.`,
  });
}

