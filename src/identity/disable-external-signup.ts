import { readExternalFlowSetupConfig } from "../config/auth";
import {
  disableExternalSelfServiceSignup,
  ExternalSignupFlowError,
} from "./external-signup-flow";

try {
  const result = await disableExternalSelfServiceSignup(readExternalFlowSetupConfig());
  const action = result.changed ? "Disabled" : "Already disabled";
  console.info(
    `${action} and verified self-service sign-up for External ID flow "${result.displayName}" (${result.flowId}). Existing-user sign-in remains enabled.`,
  );
} catch (error) {
  const code = error instanceof ExternalSignupFlowError
    ? error.code
    : error instanceof Error
      ? error.message
      : "UNKNOWN";
  console.error(`External ID sign-up lock failed (${code}).`);
  process.exitCode = 1;
}
