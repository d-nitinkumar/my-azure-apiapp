import type { Event, EventListFilter } from "../event.model";
import type { EventsRepositoryPort } from "../repository/events.repository";
import type { EventFilterStrategy } from "./event-filter.strategy";

export class ListEventsService {
  constructor(
    private readonly repository: EventsRepositoryPort,
    private readonly filterStrategies: readonly EventFilterStrategy[],
  ) {}

  async list(filter: EventListFilter): Promise<Event[]> {
    const events = await this.repository.list();
    return events.filter((event) =>
      this.filterStrategies.every((strategy) => strategy.matches(event, filter)),
    );
  }
}
