import type { Event, UpdateEventInput } from "../event.model";
import { normalizeLegacyEventTime, validateEventSchedule } from "../event-schedule";
import type { EventsRepositoryPort } from "../repository/events.repository";

export class EventScheduleValidationError extends Error {
  constructor(readonly issues: ReturnType<typeof validateEventSchedule>) {
    super("The event date and time must be in the future.");
    this.name = "EventScheduleValidationError";
  }
}

export class UpdateEventService {
  constructor(private readonly repository: EventsRepositoryPort) {}

  async update(id: string, input: UpdateEventInput, actor: string): Promise<Event | null> {
    const current = await this.repository.getById(id);
    if (!current) return null;

    const nextDate = input.date ?? current.date;
    const nextTime = input.time ?? current.time;
    const currentComparableTime = normalizeLegacyEventTime(current.time) ?? current.time;
    const scheduleChanged = nextDate !== current.date || (
      input.time !== undefined
      && normalizeLegacyEventTime(input.time) !== currentComparableTime
    );

    if (scheduleChanged) {
      const issues = validateEventSchedule(nextDate, nextTime);
      if (issues.length > 0) throw new EventScheduleValidationError(issues);
    }

    return this.repository.update(id, input, actor);
  }
}
