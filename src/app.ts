import express, { type Express } from "express";
import cors from "cors";
import pinoHttp from "pino-http";
import cookieParser from "cookie-parser";
import router from "./routes";
import { logger } from "./lib/logger";

const app: Express = express();

function parseCorsOrigins(value: string | undefined): Set<string> {
  const entries = (value ?? "")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);

  return new Set(
    entries.map((origin) => {
      let parsed: URL;
      try {
        parsed = new URL(origin);
      } catch {
        throw new Error("CORS_ORIGINS must be comma-separated HTTP(S) origins.");
      }

      if (
        !["https:", "http:"].includes(parsed.protocol) ||
        parsed.origin !== origin ||
        parsed.pathname !== "/" ||
        parsed.search ||
        parsed.hash ||
        parsed.username ||
        parsed.password
      ) {
        throw new Error(
          "CORS_ORIGINS entries must be bare HTTP(S) origins without paths or credentials.",
        );
      }

      return parsed.origin;
    }),
  );
}

const allowedCorsOrigins = parseCorsOrigins(process.env.CORS_ORIGINS);
if (process.env.NODE_ENV !== "production") {
  if (process.env.REPLIT_DEV_DOMAIN) {
    allowedCorsOrigins.add(`https://${process.env.REPLIT_DEV_DOMAIN}`);
  }
  allowedCorsOrigins.add("http://localhost:5173");
  allowedCorsOrigins.add("http://127.0.0.1:5173");
}
if (process.env.NODE_ENV === "production" && allowedCorsOrigins.size === 0) {
  throw new Error("CORS_ORIGINS must include the public web-client origin in production.");
}

app.set("trust proxy", 1);
app.use(
  pinoHttp({
    logger,
    serializers: {
      req(req) {
        return {
          id: req.id,
          method: req.method,
          url: req.url?.split("?")[0],
        };
      },
      res(res) {
        return {
          statusCode: res.statusCode,
        };
      },
    },
  }),
);

app.use(
  cors({
    credentials: true,
    origin(origin, callback) {
      if (!origin) return callback(null, false);
      return callback(null, allowedCorsOrigins.has(origin) ? origin : false);
    },
  }),
);
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());

app.use(router);

export default app;
