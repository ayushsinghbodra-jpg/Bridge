import { z } from "zod";
import { sharedEnvSchema } from "./shared";

export const webEnvSchema = sharedEnvSchema.extend({
  NEXT_PUBLIC_API_URL: z.string().url().default("http://localhost:3000/api"),

  NEXT_PUBLIC_SOCKET_URL: z.string().url().default("http://localhost:3000"),
});
