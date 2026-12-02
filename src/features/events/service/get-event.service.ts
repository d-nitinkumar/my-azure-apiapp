import type { Event } from "../event.model";
import type { EventsRepositoryPort } from "../repository/events.repository";

export class GetEventService {
  constructor(private readonly repository: EventsRepositoryPort) {}

  getById(id: string): Promise<Event | null> {
    return this.repository.getById(id);
  }
}
