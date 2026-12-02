import type { ListDirectoryQueryParams } from "../../contracts";
import type { DirectoryRepositoryPort } from "./directory.repository";

export class DirectoryService {
  constructor(private readonly repository: DirectoryRepositoryPort) {}

  list(query: ReturnType<typeof ListDirectoryQueryParams.parse>) {
    const search = query.search?.toLowerCase().trim();
    const role = query.role?.toLowerCase().trim();
    const location = query.location?.toLowerCase().trim();
    const members = this.repository.list().filter((member) => {
      const matchesSearch =
        !search ||
        [member.name, member.role, member.location, member.bio, ...(member.focus ?? [])]
          .join(" ")
          .toLowerCase()
          .includes(search);
      const matchesRole = !role || member.role.toLowerCase() === role;
      const matchesLocation = !location || member.location.toLowerCase().includes(location);
      return matchesSearch && matchesRole && matchesLocation;
    });
    return { members, total: members.length, page: query.page };
  }
}
