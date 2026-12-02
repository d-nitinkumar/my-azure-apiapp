import type { EventRegistrationResult } from "../dao/event-registrations.dao";
import type { EventRegistrationRepositoryPort } from "../repository/event-registration.repository";

export class RegisterForEventService {
  constructor(private readonly repository: EventRegistrationRepositoryPort) {}

  register(eventId: string, userId: string): Promise<EventRegistrationResult> {
    if (!eventId.trim() || !userId.trim()) {
      throw new Error("An event ID and authenticated member ID are required.");
    }
    return this.repository.register(eventId, userId);
  }
}
