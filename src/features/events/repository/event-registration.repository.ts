import type {
  EventRegistrationResult,
  EventRegistrationsDao,
} from "../dao/event-registrations.dao";

export interface EventRegistrationRepositoryPort {
  register(eventId: string, userId: string): Promise<EventRegistrationResult>;
}

export class EventRegistrationRepository implements EventRegistrationRepositoryPort {
  constructor(private readonly dao: EventRegistrationsDao) {}

  register(eventId: string, userId: string): Promise<EventRegistrationResult> {
    return this.dao.register(eventId, userId);
  }
}
