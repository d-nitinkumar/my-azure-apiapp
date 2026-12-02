import {
  changeMemberApplicationStatus,
  changeRegistrationStatus,
  claimMemberApplicationProvisioning,
  completeMemberApplicationApproval,
  deleteMemberApplication,
  failMemberApplicationProvisioning,
  getAdminApprovalHistory,
  getAdminRegistrationById,
  getApprovalHistory,
  getRegistrationById,
  invalidateMemberApplicationResponseToken,
  listAdminRegistrations,
  listLocalRecordCandidates,
  recordMemberApplicationInformationRequest,
  recordMemberApplicationReviewAction,
  recordRegistrationReviewAction,
  saveMemberApplicationExternalObjectId,
  type MemberApplicationApprovalProfile,
} from "../../identity/store";
import type { AuthConfig } from "../../config/auth";

export class ReviewRepository {
  list(
    config: AuthConfig,
    status: Parameters<typeof listAdminRegistrations>[1],
    search: Parameters<typeof listAdminRegistrations>[2],
  ) {
    return listAdminRegistrations(config, status, search);
  }

  getById(config: AuthConfig, id: string) {
    return getAdminRegistrationById(config, id);
  }

  listLocalRecordCandidates(config: AuthConfig, id: string, search?: string) {
    return listLocalRecordCandidates(config, id, search);
  }

  getHistory(config: AuthConfig, id: string) {
    return getAdminApprovalHistory(config, id);
  }

  getLegacyById(config: AuthConfig, id: string) {
    return getRegistrationById(config, id);
  }

  getLegacyHistory(config: AuthConfig, id: string) {
    return getApprovalHistory(config, id);
  }

  recordLegacyReviewAction(...args: Parameters<typeof recordRegistrationReviewAction>) {
    return recordRegistrationReviewAction(...args);
  }

  recordMemberReviewAction(...args: Parameters<typeof recordMemberApplicationReviewAction>) {
    return recordMemberApplicationReviewAction(...args);
  }

  requestMemberInformation(...args: Parameters<typeof recordMemberApplicationInformationRequest>) {
    return recordMemberApplicationInformationRequest(...args);
  }

  invalidateResponseToken(...args: Parameters<typeof invalidateMemberApplicationResponseToken>) {
    return invalidateMemberApplicationResponseToken(...args);
  }

  claimProvisioning(...args: Parameters<typeof claimMemberApplicationProvisioning>) {
    return claimMemberApplicationProvisioning(...args);
  }

  saveExternalObjectId(...args: Parameters<typeof saveMemberApplicationExternalObjectId>) {
    return saveMemberApplicationExternalObjectId(...args);
  }

  completeApproval(...args: Parameters<typeof completeMemberApplicationApproval>) {
    return completeMemberApplicationApproval(...args);
  }

  failProvisioning(...args: Parameters<typeof failMemberApplicationProvisioning>) {
    return failMemberApplicationProvisioning(...args);
  }

  changeMemberStatus(...args: Parameters<typeof changeMemberApplicationStatus>) {
    return changeMemberApplicationStatus(...args);
  }

  changeLegacyStatus(...args: Parameters<typeof changeRegistrationStatus>) {
    return changeRegistrationStatus(...args);
  }

  deleteMemberApplication(...args: Parameters<typeof deleteMemberApplication>) {
    return deleteMemberApplication(...args);
  }
}

export type ApprovalProfile = MemberApplicationApprovalProfile;
