import type { AuthConfig } from "../../config/auth";
import type { ExternalIdentityGateway } from "./external-identity.gateway";
import type { ReviewRepository } from "./review.repository";

export class ReviewService {
  constructor(
    private readonly repository: ReviewRepository,
    private readonly externalIdentity: ExternalIdentityGateway,
  ) {}

  list(config: AuthConfig, status?: string, search?: string) {
    return this.repository.list(config, status, search);
  }

  getById(config: AuthConfig, id: string) {
    return this.repository.getById(config, id);
  }

  listLocalRecordCandidates(config: AuthConfig, id: string, search?: string) {
    return this.repository.listLocalRecordCandidates(config, id, search);
  }

  getHistory(config: AuthConfig, id: string) {
    return this.repository.getHistory(config, id);
  }

  getLegacyById(config: AuthConfig, id: string) {
    return this.repository.getLegacyById(config, id);
  }

  getLegacyHistory(config: AuthConfig, id: string) {
    return this.repository.getLegacyHistory(config, id);
  }

  recordLegacyReviewAction(...args: Parameters<ReviewRepository["recordLegacyReviewAction"]>) {
    return this.repository.recordLegacyReviewAction(...args);
  }

  recordMemberReviewAction(...args: Parameters<ReviewRepository["recordMemberReviewAction"]>) {
    return this.repository.recordMemberReviewAction(...args);
  }

  requestMemberInformation(...args: Parameters<ReviewRepository["requestMemberInformation"]>) {
    return this.repository.requestMemberInformation(...args);
  }

  invalidateResponseToken(...args: Parameters<ReviewRepository["invalidateResponseToken"]>) {
    return this.repository.invalidateResponseToken(...args);
  }

  claimProvisioning(...args: Parameters<ReviewRepository["claimProvisioning"]>) {
    return this.repository.claimProvisioning(...args);
  }

  saveExternalObjectId(...args: Parameters<ReviewRepository["saveExternalObjectId"]>) {
    return this.repository.saveExternalObjectId(...args);
  }

  completeApproval(...args: Parameters<ReviewRepository["completeApproval"]>) {
    return this.repository.completeApproval(...args);
  }

  failProvisioning(...args: Parameters<ReviewRepository["failProvisioning"]>) {
    return this.repository.failProvisioning(...args);
  }

  changeMemberStatus(...args: Parameters<ReviewRepository["changeMemberStatus"]>) {
    return this.repository.changeMemberStatus(...args);
  }

  changeLegacyStatus(...args: Parameters<ReviewRepository["changeLegacyStatus"]>) {
    return this.repository.changeLegacyStatus(...args);
  }

  deleteMemberApplication(...args: Parameters<ReviewRepository["deleteMemberApplication"]>) {
    return this.repository.deleteMemberApplication(...args);
  }

  findExistingExternalCustomerAccount(
    ...args: Parameters<ExternalIdentityGateway["findExistingExternalCustomerAccount"]>
  ) {
    return this.externalIdentity.findExistingExternalCustomerAccount(...args);
  }

  provisionExternalCustomerAccount(
    ...args: Parameters<ExternalIdentityGateway["provisionExternalCustomerAccount"]>
  ) {
    return this.externalIdentity.provisionExternalCustomerAccount(...args);
  }

  updateExternalCustomerAccount(
    ...args: Parameters<ExternalIdentityGateway["updateExternalCustomerAccount"]>
  ) {
    return this.externalIdentity.updateExternalCustomerAccount(...args);
  }
}
