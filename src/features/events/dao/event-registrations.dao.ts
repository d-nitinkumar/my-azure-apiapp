export type EventRegistrationResult =
  | {
      status: "registered";
      registeredAt: string;
      registrationCount: number;
      attendees: number;
    }
  | { status: "already_registered" }
  | { status: "registration_closed" }
  | { status: "event_not_found" };

export interface EventRegistrationsDao {
  register(eventId: string, userId: string): Promise<EventRegistrationResult>;
}
