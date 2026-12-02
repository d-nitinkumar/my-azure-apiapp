import type { Event, EventListFilter } from "../event.model";

export interface EventFilterStrategy {
  matches(event: Event, filter: EventListFilter): boolean;
}
