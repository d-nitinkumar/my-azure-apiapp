import { spawnSync } from "node:child_process";
import { cp, mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const apiDirectory = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const standaloneFiles = [
  ".env.example",
  "EXTERNAL_ID_SIGNUP.md",
  "README.md",
  "build.mjs",
  "package-lock.json",
  "package.json",
  "tsconfig.json",
];
const standaloneDirectories = ["database", "docs", "scripts", "src"];
const temporaryParent = os.tmpdir();
const isolatedDirectory = await mkdtemp(path.join(temporaryParent, "b2c-api-standalone-"));

function runNpm(args) {
  const command = process.platform === "win32" ? "npm.cmd" : "npm";
  console.log(`\n[standalone API] ${command} ${args.join(" ")}`);

  const result = spawnSync(command, args, {
    cwd: isolatedDirectory,
    env: process.env,
    shell: process.platform === "win32",
    stdio: "inherit",
  });

  if (result.error) {
    throw new Error(
      `Could not run "${command} ${args.join(" ")}" in the isolated API copy: ${result.error.message}`,
    );
  }
  if (result.status !== 0) {
    const status =
      result.status === null
        ? `terminated by signal ${result.signal ?? "unknown"}`
        : `exited with code ${result.status}`;
    throw new Error(
      `"${command} ${args.join(" ")}" ${status} in the isolated API copy. ` +
        "This usually means the standalone API depends on a file that was not copied from b2c-api.",
    );
  }
}

try {
  for (const file of standaloneFiles) {
    await cp(path.join(apiDirectory, file), path.join(isolatedDirectory, file));
  }
  for (const directory of standaloneDirectories) {
    await cp(
      path.join(apiDirectory, directory),
      path.join(isolatedDirectory, directory),
      { recursive: true },
    );
  }

  console.log(
    `[standalone API] Verifying a copy of documented API files in ${isolatedDirectory}`,
  );
  runNpm(["ci"]);
  runNpm(["run", "typecheck"]);
  runNpm(["run", "build"]);
  runNpm(["run", "check:startup"]);
  console.log("\n[standalone API] All isolated-copy checks passed.");
} catch (error) {
  console.error(
    `\n[standalone API] Verification failed: ${error instanceof Error ? error.message : String(error)}`,
  );
  process.exitCode = 1;
} finally {
  await rm(isolatedDirectory, { recursive: true, force: true });
}
