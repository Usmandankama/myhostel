import nodemailer from "nodemailer";
import { env } from "../config/env";

export interface Mail {
  to: string;
  subject: string;
  text: string;
  html?: string;
}

const transport = env.smtpUrl ? nodemailer.createTransport(env.smtpUrl) : null;

/** Emails sent while NODE_ENV=test, so tests can read links out of them. */
export const sentMail: Mail[] = [];

/**
 * Sends an email without making the request wait for it. Without SMTP_URL the email is printed
 * to the console. Failures are logged, never thrown: a slow mail server must not fail a request.
 */
export function sendMail(mail: Mail) {
  if (env.isTest) {
    sentMail.push(mail);
    return;
  }
  if (!transport) {
    console.info(`\n[mail] to ${mail.to}: ${mail.subject}\n${mail.text}\n`);
    return;
  }
  transport.sendMail({ from: env.mailFrom, ...mail }).catch((err) => {
    console.error(`[mail] failed to send "${mail.subject}" to ${mail.to}:`, err);
  });
}

export const webLink = (path: string, params: Record<string, string> = {}) => {
  const url = new URL(path, env.webUrl);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  return url.toString();
};

// ---------- Templates ----------

export const emails = {
  verifyEmail: (to: string, name: string, token: string): Mail => {
    const link = webLink("/verify-email", { token });
    return {
      to,
      subject: "Confirm your email",
      text: `Hi ${name},\n\nConfirm your email address to finish setting up your account:\n${link}\n\nThis link expires in 24 hours.`,
    };
  },
  resetPassword: (to: string, name: string, token: string): Mail => {
    const link = webLink("/reset-password", { token });
    return {
      to,
      subject: "Reset your password",
      text: `Hi ${name},\n\nUse this link to choose a new password:\n${link}\n\nIt expires in 1 hour. If you didn't ask for this, you can ignore this email.`,
    };
  },
  invite: (to: string, name: string, universityName: string, role: string, token: string): Mail => {
    const link = webLink("/reset-password", { token, invite: "1" });
    return {
      to,
      subject: `You've been invited to ${universityName}`,
      text: `Hi ${name},\n\nYou've been added to ${universityName} as ${role}. Choose a password to sign in:\n${link}\n\nThis link expires in 7 days.`,
    };
  },
  paymentReminder: (to: string, name: string, universityName: string, title: string, body: string): Mail => ({
    to,
    subject: `${title} to keep your room`,
    text: `Hi ${name},\n\n${title} at the ${universityName} housing office. ${body}\n\nSee your booking:\n${webLink("/my-stay")}`,
  }),
  rent: (to: string, name: string, universityName: string, title: string, body: string): Mail => ({
    to,
    subject: title,
    text: `Hi ${name},\n\n${title}. ${body}\n\nSee your rent at ${universityName}:\n${webLink("/my-stay")}`,
  }),
  bookingCancelled: (to: string, name: string, universityName: string, reason: string): Mail => ({
    to,
    subject: "Your booking was cancelled",
    text: `Hi ${name},\n\nYour room booking at ${universityName} was cancelled: ${reason}\n\nIf you still need a room, contact the housing office.\n${webLink("/my-stay")}`,
  }),
  addedToUniversity: (to: string, name: string, universityName: string, role: string): Mail => ({
    to,
    subject: `You've been added to ${universityName}`,
    text: `Hi ${name},\n\nYou now have access to ${universityName} as ${role}. Sign in to get started:\n${webLink("/login")}`,
  }),
};
