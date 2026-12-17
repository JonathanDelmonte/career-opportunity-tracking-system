import pino from "pino";

/** Logs estruturados (JSON). Campos sensíveis são removidos automaticamente. */
export const logger = pino({
  level: process.env.LOG_LEVEL ?? "info",
  base: { app: "farol" },
  redact: {
    paths: [
      "password",
      "*.password",
      "passwordHash",
      "*.passwordHash",
      "token",
      "*.token",
      "secret",
      "*.secret",
      "apiKey",
      "*.apiKey",
      "headers.cookie",
      "headers.authorization",
    ],
    censor: "[redacted]",
  },
});
