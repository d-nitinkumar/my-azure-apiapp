import { spawn } from "node:child_process";
import { createServer } from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";

const apiDirectory = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const startupTimeoutMs = 15_000;

async function getAvailablePort() {
  const server = createServer();
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });

  const address = server.address();
  if (!address || typeof address === "string") {
    server.close();
    throw new Error("Could not determine an available local port.");
  }

  await new Promise((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
  return address.port;
}

function delay(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

const port = await getAvailablePort();
const child = spawn(
  process.execPath,
  [
    "--env-file-if-exists=.env",
    "--enable-source-maps",
    "./dist/server.mjs",
  ],
  {
    cwd: apiDirectory,
    env: { ...process.env, NODE_ENV: "test", PORT: String(port) },
    stdio: ["ignore", "pipe", "pipe"],
  },
);

let output = "";
child.stdout.setEncoding("utf8").on("data", (chunk) => {
  output += chunk;
});
child.stderr.setEncoding("utf8").on("data", (chunk) => {
  output += chunk;
});

let childExit;
const exited = new Promise((resolve) => {
  child.once("error", (error) => {
    childExit = error;
    resolve();
  });
  child.once("exit", (code, signal) => {
    childExit = new Error(`API exited before becoming healthy (code=${code}, signal=${signal}).`);
    resolve();
  });
});

try {
  const deadline = Date.now() + startupTimeoutMs;
  let healthy = false;

  while (Date.now() < deadline) {
    if (childExit) throw childExit;

    try {
      const response = await fetch(`http://127.0.0.1:${port}/api/v1/healthz`, {
        signal: AbortSignal.timeout(1_000),
      });
      const body = await response.json();
      if (response.ok && body.status === "ok") {
        healthy = true;
        break;
      }
      throw new Error(`Unexpected health response: HTTP ${response.status}.`);
    } catch (error) {
      if (error instanceof SyntaxError) throw error;
      await Promise.race([delay(250), exited]);
    }
  }

  if (!healthy) {
    throw new Error(`API did not become healthy within ${startupTimeoutMs} ms.`);
  }

  const legacyResponse = await fetch(`http://127.0.0.1:${port}/api/healthz`);
  if (legacyResponse.status !== 404) {
    throw new Error(`Legacy API path must return 404, received HTTP ${legacyResponse.status}.`);
  }

  console.log(`API startup health check passed on configured port ${port}.`);
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);
  throw new Error(`${message}${output ? `\nAPI output:\n${output}` : ""}`);
} finally {
  if (child.exitCode === null && child.signalCode === null) {
    child.kill();
    await Promise.race([
      new Promise((resolve) => child.once("exit", resolve)),
      delay(2_000),
    ]);
    if (child.exitCode === null && child.signalCode === null) child.kill("SIGKILL");
  }
}
