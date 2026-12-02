import type { AuthConfig } from "../../config/auth";
import type { AdminUsersRepository } from "./admin-users.repository";

export class AdminUsersService {
  constructor(private readonly repository: AdminUsersRepository) {}

  list(config: AuthConfig) {
    return this.repository.list(config);
  }

  assignRole(...args: Parameters<AdminUsersRepository["assignRole"]>) {
    return this.repository.assignRole(...args);
  }
}
