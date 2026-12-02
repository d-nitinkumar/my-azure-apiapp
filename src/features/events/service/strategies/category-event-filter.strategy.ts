import type { Event, EventListFilter } from "../../event.model";
import type { EventFilterStrategy } from "../event-filter.strategy";

export class CategoryEventFilterStrategy implements EventFilterStrategy {
  matches(event: Event, filter: EventListFilter): boolean {
    const hasCategoryFilter = filter.category !== undefined || filter.type !== undefined;
    if (!hasCategoryFilter) return true;

    const category = (filter.category ?? filter.type)?.trim().toLowerCase();
    return Boolean(category) && event.type.toLowerCase() === category;
  }
}
