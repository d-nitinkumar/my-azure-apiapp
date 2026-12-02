import type { Event, EventListFilter } from "../../event.model";
import type { EventFilterStrategy } from "../event-filter.strategy";

export class SearchEventFilterStrategy implements EventFilterStrategy {
  matches(event: Event, filter: EventListFilter): boolean {
    const search = filter.search?.trim().toLowerCase();
    if (!search) return true;

    return [event.title, event.type, event.location, event.description]
      .join(" ")
      .toLowerCase()
      .includes(search);
  }
}
