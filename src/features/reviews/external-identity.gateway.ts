import {
  findExistingExternalCustomerAccount,
  provisionExternalCustomerAccount,
  updateExternalCustomerAccount,
} from "../../identity/external-provisioning";

export interface ExternalIdentityGateway {
  findExistingExternalCustomerAccount: typeof findExistingExternalCustomerAccount;
  provisionExternalCustomerAccount: typeof provisionExternalCustomerAccount;
  updateExternalCustomerAccount: typeof updateExternalCustomerAccount;
}

export class MicrosoftGraphExternalIdentityAdapter implements ExternalIdentityGateway {
  findExistingExternalCustomerAccount = findExistingExternalCustomerAccount;
  provisionExternalCustomerAccount = provisionExternalCustomerAccount;
  updateExternalCustomerAccount = updateExternalCustomerAccount;
}
