import type { EventsRepositoryPort } from "../repository/events.repository";

export class DeleteEventService {
  constructor(private readonly repository: EventsRepositoryPort) {}

  delete(id: string): Promise<boolean> {
    return this.repository.delete(id);
  }
}
