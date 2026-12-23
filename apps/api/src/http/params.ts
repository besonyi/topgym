import { z } from 'zod';
import { AppError } from './errors';

const idSchema = z.uuid().toLowerCase();

/** An id in the URL, `:id` unless named; one that could not be an id is answered like an unknown one. */
export function idParam(params: unknown, name = 'id'): string {
  const parsed = idSchema.safeParse((params as Record<string, unknown>)[name]);
  if (!parsed.success) throw new AppError(404, 'not_found');
  return parsed.data;
}
