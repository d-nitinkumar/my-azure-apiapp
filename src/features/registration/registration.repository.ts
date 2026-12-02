import {
  createMemberApplication,
  getMemberApplicationResponseRequest,
  submitMemberApplicationResponse,
  updateExternalRegistration,
  type MemberApplicationResponseRequest,
} from "../../identity/store";
import type { AuthConfig } from "../../config/auth";

export class RegistrationRepository {
  createApplication(
    config: AuthConfig,
    input: Parameters<typeof createMemberApplication>[1],
  ) {
    return createMemberApplication(config, input);
  }

  updateExistingMember(
    config: AuthConfig,
    userId: string,
    input: Parameters<typeof updateExternalRegistration>[2],
  ) {
    return updateExternalRegistration(config, userId, input);
  }

  getResponseRequest(config: AuthConfig, tokenHash: string) {
    return getMemberApplicationResponseRequest(config, tokenHash);
  }

  submitResponse(config: AuthConfig, tokenHash: string, response: string) {
    return submitMemberApplicationResponse(config, tokenHash, response);
  }
}
