import { z } from "zod";
import { CalendarDate } from "./calendar-date.dto";
import { EVENT_TIME_24_HOUR_PATTERN, validateEventSchedule } from "../event-schedule";

const eventFields = {
  title: z.string().trim().min(1).max(240),
  type: z.string().trim().min(1).max(100),
  date: CalendarDate,
  time: z.string()
    .trim()
    .min(1, "Enter an event time.")
    .regex(EVENT_TIME_24_HOUR_PATTERN, "Use 24-hour time in HH:mm format (for example, 18:30)."),
  location: z.string().trim().min(1).max(240),
  isVirtual: z.boolean(),
  description: z.string().trim().min(1),
  accent: z.string().trim().min(1).max(40),
};

export const CreateEventBody = z.object({
  title: eventFields.title,
  type: eventFields.type,
  date: eventFields.date,
  time: eventFields.time,
  location: eventFields.location,
  isVirtual: z.boolean().default(false),
  description: eventFields.description,
  registrationEnabled: z.boolean().default(true),
  accent: eventFields.accent.optional(),
}).superRefine((input, context) => {
  if (!CalendarDate.safeParse(input.date).success || !EVENT_TIME_24_HOUR_PATTERN.test(input.time)) {
    return;
  }

  for (const issue of validateEventSchedule(input.date, input.time)) {
    context.addIssue({
      code: "custom",
      path: [issue.field],
      message: issue.message,
    });
  }
});

export const UpdateEventBody = z.object({
  title: eventFields.title.optional(),
  type: eventFields.type.optional(),
  date: eventFields.date.optional(),
  time: eventFields.time.optional(),
  location: eventFields.location.optional(),
  isVirtual: eventFields.isVirtual.optional(),
  description: eventFields.description.optional(),
  registrationEnabled: z.boolean().optional(),
  accent: eventFields.accent.optional(),
}).refine(
  (input) => Object.values(input).some((value) => value !== undefined),
  "At least one event field must be provided.",
);
