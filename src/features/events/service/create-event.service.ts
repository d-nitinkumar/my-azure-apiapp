import type { CreateEventInput, Event } from "../event.model";
import type { EventsRepositoryPort } from "../repository/events.repository";

export class CreateEventService {
  constructor(private readonly repository: EventsRepositoryPort) {}

  create(input: CreateEventInput, actor: string): Promise<Event> {
    return this.repository.create(input, actor);
  }
}
