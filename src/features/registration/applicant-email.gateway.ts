import { sendApplicantInformationRequestEmail } from "../../identity/email-notifications";

export interface ApplicantEmailGateway {
  sendApplicantInformationRequestEmail: typeof sendApplicantInformationRequestEmail;
}

export class ApplicantEmailAdapter implements ApplicantEmailGateway {
  sendApplicantInformationRequestEmail = sendApplicantInformationRequestEmail;
}
