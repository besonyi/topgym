import { z } from 'zod';

export const LANGUAGES = ['en', 'ro'] as const;
export const languageSchema = z.enum(LANGUAGES);
export type Language = z.infer<typeof languageSchema>;

export const usernameSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9_.-]{3,30}$/);

export const passwordSchema = z.string().min(10).max(200);

/**
 * Looser than the rules for creating an account: a username or password that could never have
 * been set is simply wrong, and answered like any other wrong one. The limits only bound the work.
 */
export const signInSchema = z.object({
  username: z.string().trim().toLowerCase().max(200),
  password: z.string().max(200),
});
export type SignInInput = z.infer<typeof signInSchema>;

export const updateMeSchema = z.object({ language: languageSchema });
export type UpdateMeInput = z.infer<typeof updateMeSchema>;

export const changePasswordSchema = z
  .object({ current: z.string().max(200), next: passwordSchema })
  .refine((input) => input.next !== input.current, { path: ['next'] });
export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;

/** The signed-in person as the API describes them: the answer of sign-in, GET and PATCH /me. */
export interface Person {
  id: string;
  username: string;
  language: Language;
  isAdmin: boolean;
  mustChangePassword: boolean;
}
