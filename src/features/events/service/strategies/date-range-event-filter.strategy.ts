import type { Event, EventListFilter } from "../../event.model";
import type { EventFilterStrategy } from "../event-filter.strategy";

export class DateRangeEventFilterStrategy implements EventFilterStrategy {
  matches(event: Event, filter: EventListFilter): boolean {
    const matchesExactDate = !filter.date || event.date === filter.date;
    const matchesFromDate = !filter.dateFrom || event.date >= filter.dateFrom;
    const matchesToDate = !filter.dateTo || event.date <= filter.dateTo;

    return matchesExactDate && matchesFromDate && matchesToDate;
  }
}
