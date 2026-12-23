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
const port = Number(optional("PORT", "4000"));

export const env = {
  nodeEnv,
  isProduction: nodeEnv === "production",
  isTest: nodeEnv === "test",
  port,
  databaseUrl: required("DATABASE_URL"),
  dbLogging: optional("DB_LOGGING", "false") === "true",
  /** Students can "pay" online without a gateway: it always succeeds and no money moves. Never in production. */
  testPayments: nodeEnv !== "production",
  jwtSecret: required("JWT_SECRET"),
  accessTokenTtlDays: Number(optional("ACCESS_TOKEN_TTL_DAYS", "7")),
  webUrl: optional("WEB_URL", "http://localhost:3000").replace(/\/$/, ""),
  smtpUrl: process.env.SMTP_URL || "",
  mailFrom: optional("MAIL_FROM", "MyHostel <no-reply@myhostel.local>"),
  /** Where browsers reach this API. Only used for file links when files are kept on disk. */
  publicApiUrl: optional("PUBLIC_API_URL", `http://localhost:${port}`).replace(/\/$/, ""),
  /** Overpass API server for finding stations, universities and groceries near a property. */
  overpassUrl: optional("OVERPASS_URL", "https://overpass-api.de/api/interpreter"),
  /** S3-compatible object storage. With no bucket, files are kept on disk in `storageDir`. */
  s3: {
    bucket: process.env.S3_BUCKET || "",
    endpoint: process.env.S3_ENDPOINT || undefined,
    region: process.env.S3_REGION || undefined,
    accessKeyId: process.env.S3_ACCESS_KEY_ID || undefined,
    secretAccessKey: process.env.S3_SECRET_ACCESS_KEY || undefined,
  },
  storageDir: optional("STORAGE_DIR", ".storage"),
} as const;

if (env.isProduction && env.jwtSecret.length < 32) {
  throw new Error("JWT_SECRET must be at least 32 characters in production.");
}
if (env.isProduction && !env.s3.bucket) {
  throw new Error("Set S3_BUCKET in production: files kept on the API server's disk are for development only.");
}
