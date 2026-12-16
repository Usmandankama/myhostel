// Reads and checks environment variables once, at startup.
// Bun loads backend/.env automatically.

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing environment variable ${name}. See backend/.env.example.`);
  return value;
}

function optional(name: string, fallback: string): string {
  return process.env[name] || fallback;
}

const nodeEnv = optional("NODE_ENV", "development");

export const env = {
  nodeEnv,
  isProduction: nodeEnv === "production",
  isTest: nodeEnv === "test",
  port: Number(optional("PORT", "4000")),
  databaseUrl: required("DATABASE_URL"),
  dbLogging: optional("DB_LOGGING", "false") === "true",
  jwtSecret: required("JWT_SECRET"),
  accessTokenTtlDays: Number(optional("ACCESS_TOKEN_TTL_DAYS", "7")),
  webUrl: optional("WEB_URL", "http://localhost:3000").replace(/\/$/, ""),
  smtpUrl: process.env.SMTP_URL || "",
  mailFrom: optional("MAIL_FROM", "MyHostel <no-reply@myhostel.local>"),
} as const;

if (env.isProduction && env.jwtSecret.length < 32) {
  throw new Error("JWT_SECRET must be at least 32 characters in production.");
}
