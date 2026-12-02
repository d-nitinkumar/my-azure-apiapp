import type { AuthConfig } from "../../config/auth";
import type { ApplicantEmailGateway } from "./applicant-email.gateway";
import type { RegistrationRepository } from "./registration.repository";

export class RegistrationService {
  constructor(
    private readonly repository: RegistrationRepository,
    private readonly applicantEmail: ApplicantEmailGateway,
  ) {}

  submitApplication(config: AuthConfig, input: Parameters<RegistrationRepository["createApplication"]>[1]) {
    return this.repository.createApplication(config, input);
  }

  completeExistingMember(
    config: AuthConfig,
    userId: string,
    input: Parameters<RegistrationRepository["updateExistingMember"]>[2],
  ) {
    return this.repository.updateExistingMember(config, userId, input);
  }

  getResponseRequest(config: AuthConfig, tokenHash: string) {
    return this.repository.getResponseRequest(config, tokenHash);
  }

  submitResponse(config: AuthConfig, tokenHash: string, response: string) {
    return this.repository.submitResponse(config, tokenHash, response);
  }

  sendInformationRequestEmail(...args: Parameters<ApplicantEmailGateway["sendApplicantInformationRequestEmail"]>) {
    return this.applicantEmail.sendApplicantInformationRequestEmail(...args);
  }
}
