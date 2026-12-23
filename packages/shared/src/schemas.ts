import { z } from 'zod';

export const LANGUAGES = ['en', 'ro'] as const;
export const languageSchema = z.enum(LANGUAGES);
export type Language = z.infer<typeof languageSchema>;

export const usernameSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9_.-]{3,30}$/);

/**
 * Passwords are measured as they are hashed, in NFKC, so that a letter typed as two code points
 * counts once. The limit on the raw text only bounds the work of normalising it.
 */
const passwordText = z.string().max(1000).normalize('NFKC');

export const passwordSchema = passwordText.pipe(z.string().min(10).max(200));

/** A password someone claims to have: any length that could be one. */
const givenPassword = passwordText.pipe(z.string().max(200));

/**
 * Looser than the rules for creating an account: a username or password that could never have
 * been set is simply wrong, and answered like any other wrong one. The limits only bound the work.
 */
export const signInSchema = z.object({
  username: z.string().trim().toLowerCase().max(200),
  password: givenPassword,
});
export type SignInInput = z.infer<typeof signInSchema>;

export const updateMeSchema = z.object({ language: languageSchema });
export type UpdateMeInput = z.infer<typeof updateMeSchema>;

export const changePasswordSchema = z
  .object({ current: givenPassword, next: passwordSchema })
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
