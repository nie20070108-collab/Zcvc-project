import express, { type ErrorRequestHandler, type RequestHandler } from "express";
import { randomUUID } from "node:crypto";

export function createApp(authRouter?: express.Router) {
const app = express();
app.disable("x-powered-by");
const requestId: RequestHandler = (_req, res, next) => {
  const id = randomUUID();
  res.locals.requestId = id;
  res.setHeader("X-Request-Id", id);
  next();
};
app.use(requestId);
app.use(express.json({ limit: "1mb" }));
app.get("/api/v1/health", (_req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.json({ status: "ok", database: "not_configured" });
});
if (authRouter) app.use("/api/v1", authRouter);
app.use((_req, res) => {
  res.status(404).json({ error: { code: "NOT_FOUND", message: "Not found", requestId: res.locals.requestId } });
});
const handleError: ErrorRequestHandler = (err: unknown, _req, res, next) => {
  if (res.headersSent) return next(err);
  const type = typeof err === "object" && err !== null && "type" in err ? err.type : undefined;
  if (type === "entity.parse.failed") {
    res.status(400).json({ error: { code: "INVALID_JSON", message: "Invalid JSON", requestId: res.locals.requestId } });
    return;
  }
  if (type === "entity.too.large") {
    res.status(413).json({ error: { code: "PAYLOAD_TOO_LARGE", message: "Request body is too large", requestId: res.locals.requestId } });
    return;
  }
  console.error("Unhandled request error", { requestId: res.locals.requestId, error: err });
  res.status(500).json({ error: { code: "INTERNAL_ERROR", message: "Internal server error", requestId: res.locals.requestId } });
};
app.use(handleError);
return app;
}

export const app = createApp();
