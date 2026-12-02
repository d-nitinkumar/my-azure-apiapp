export type EventRecord = {
  id: string;
  title: string;
  type: string;
  date: string;
  time: string;
  location: string;
  isVirtual: boolean;
  description: string;
  attendees: number;
  registrationCount: number;
  registrationEnabled: boolean;
  accent: string | null;
};

export type NewEventRecord = Omit<EventRecord, "attendees" | "registrationCount">;
export type EventUpdateRecord = Partial<Omit<EventRecord, "id" | "attendees" | "registrationCount">>;

export interface EventsDao {
  list(): Promise<EventRecord[]>;
  getById(id: string): Promise<EventRecord | null>;
  create(record: NewEventRecord, actor: string): Promise<EventRecord>;
  update(id: string, patch: EventUpdateRecord, actor: string): Promise<EventRecord | null>;
  delete(id: string): Promise<boolean>;
}
