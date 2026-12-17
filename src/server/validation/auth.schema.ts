import { z } from "zod";

export const loginSchema = z.object({
  email: z.string().trim().toLowerCase().pipe(z.email("Enter a valid email address").max(254)),
  // bcrypt only uses the first 72 bytes; cap length so huge inputs can't be used to burn CPU.
  password: z.string().min(1, "Password is required").max(72, "Password is too long"),
});

export type LoginInput = z.infer<typeof loginSchema>;
