import { z } from "zod";

export const RegisterEventParams = z.object({
  id: z.string().trim().min(1).max(64),
});
