import { assignInternalRole, listInternalUsers } from "../../identity/store";
import type { AuthConfig } from "../../config/auth";

export class AdminUsersRepository {
  list(config: AuthConfig) {
    return listInternalUsers(config);
  }

  assignRole(...args: Parameters<typeof assignInternalRole>) {
    return assignInternalRole(...args);
  }
}
