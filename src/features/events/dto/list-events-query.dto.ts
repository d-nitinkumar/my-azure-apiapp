import { z } from "zod";
import { CalendarDate } from "./calendar-date.dto";

export const ListEventsQuery = z
  .object({
    search: z.string().trim().max(200).optional(),
    category: z.string().trim().max(100).optional(),
    type: z.string().trim().max(100).optional(),
    date: CalendarDate.optional(),
    dateFrom: CalendarDate.optional(),
    dateTo: CalendarDate.optional(),
  })
  .superRefine((query, context) => {
    if (query.dateFrom && query.dateTo && query.dateFrom > query.dateTo) {
      context.addIssue({
        code: "custom",
        path: ["dateTo"],
        message: "dateTo must be on or after dateFrom.",
      });
    }
  });
