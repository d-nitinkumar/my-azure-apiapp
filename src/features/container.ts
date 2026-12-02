import { AdminUsersRepository } from "./admin-users/admin-users.repository";
import { AdminUsersService } from "./admin-users/admin-users.service";
import { AuthRepository } from "./auth/auth.repository";
import { AuthService } from "./auth/auth.service";
import { RegistrationRepository } from "./registration/registration.repository";
import { RegistrationService } from "./registration/registration.service";
import { ApplicantEmailAdapter } from "./registration/applicant-email.gateway";
import { MicrosoftGraphExternalIdentityAdapter } from "./reviews/external-identity.gateway";
import { ReviewRepository } from "./reviews/review.repository";
import { ReviewService } from "./reviews/review.service";

export const authService = new AuthService(new AuthRepository());
export const registrationService = new RegistrationService(
  new RegistrationRepository(),
  new ApplicantEmailAdapter(),
);
export const reviewService = new ReviewService(
  new ReviewRepository(),
  new MicrosoftGraphExternalIdentityAdapter(),
);
export const adminUsersService = new AdminUsersService(new AdminUsersRepository());
