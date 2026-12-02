import app from "./app";
import { assertEventsTimeZoneConfiguration } from "./features/events/event-schedule";
import { logger } from "./lib/logger";

assertEventsTimeZoneConfiguration();

const rawPort = process.env["PORT"];

if (!rawPort) {
  throw new Error(
    "PORT is required. Set it in .env for local runs or in the process environment.",
  );
}

const port = Number(rawPort);

if (Number.isNaN(port) || port <= 0) {
  throw new Error(`Invalid PORT value: "${rawPort}"`);
}

app.listen(port, (err) => {
  if (err) {
    logger.error({ err }, "Error listening on port");
    process.exit(1);
  }

  logger.info({ port }, "Server listening");
});
