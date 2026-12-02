export type Event = {
  id: string;
  title: string;
  type: string;
  date: string;
  time: string;
  location: string;
  isVirtual: boolean;
  description: string;
  attendees?: number;
  registrationCount?: number;
  registrationEnabled: boolean;
  accent?: string;
};

export type CreateEventInput = Omit<Event, "id" | "attendees" | "registrationCount" | "registrationEnabled"> & {
  registrationEnabled?: boolean;
};

export type UpdateEventInput = Partial<Omit<Event, "id" | "attendees" | "registrationCount">>;

export type EventListFilter = {
  search?: string;
  category?: string;
  type?: string;
  date?: string;
  dateFrom?: string;
  dateTo?: string;
};
