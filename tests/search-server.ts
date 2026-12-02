import express from "express";
import { createPortalRouter } from "../src/routes/portal";

const app = express();
app.use(express.json());
app.use("/api/v1", createPortalRouter(() => "browser-search-test-member"));

const port = Number(process.env.PORT ?? 0);
const server = app.listen(port, "127.0.0.1", () => {
  const address = server.address();
  if (address && typeof address !== "string") {
    process.stdout.write(`SEARCH_TEST_API_URL=http://127.0.0.1:${address.port}\n`);
  }
});

process.on("SIGTERM", () => {
  server.close(() => process.exit(0));
});
