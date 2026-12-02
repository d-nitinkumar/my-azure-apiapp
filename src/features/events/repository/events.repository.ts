import { randomUUID } from "node:crypto";
import type { Event, CreateEventInput, UpdateEventInput } from "../event.model";
import type { EventRecord, EventsDao, NewEventRecord } from "../dao/events.dao";

export interface EventsRepositoryPort {
  list(): Promise<Event[]>;
  getById(id: string): Promise<Event | null>;
  create(input: CreateEventInput, actor: string): Promise<Event>;
  update(id: string, input: UpdateEventInput, actor: string): Promise<Event | null>;
  delete(id: string): Promise<boolean>;
}

function toEvent(record: EventRecord): Event {
  return {
    id: record.id,
    title: record.title,
    type: record.type,
    date: record.date,
    time: record.time,
    location: record.location,
    isVirtual: record.isVirtual,
    description: record.description,
    attendees: record.attendees,
    registrationCount: record.registrationCount,
    registrationEnabled: record.registrationEnabled,
    ...(record.accent ? { accent: record.accent } : {}),
  };
}

export class EventsRepository implements EventsRepositoryPort {
  constructor(private readonly dao: EventsDao) {}

  async list(): Promise<Event[]> {
    return (await this.dao.list()).map(toEvent);
  }

  async getById(id: string): Promise<Event | null> {
    const record = await this.dao.getById(id);
    return record ? toEvent(record) : null;
  }

  async create(input: CreateEventInput, actor: string): Promise<Event> {
    const eventRecord: NewEventRecord = {
      id: randomUUID(),
      title: input.title,
      type: input.type,
      date: input.date,
      time: input.time,
      location: input.location,
      isVirtual: input.isVirtual,
      description: input.description,
      registrationEnabled: input.registrationEnabled ?? true,
      accent: input.accent ?? null,
    };
    return toEvent(await this.dao.create(eventRecord, actor));
  }

  async update(id: string, input: UpdateEventInput, actor: string): Promise<Event | null> {
    const record = await this.dao.update(id, input, actor);
    return record ? toEvent(record) : null;
  }

  delete(id: string): Promise<boolean> {
    return this.dao.delete(id);
  }
}
