import { z } from 'zod';
import { AppError } from './errors';

const idParams = z.object({ id: z.uuid().toLowerCase() });

/** The `:id` of the URL; an id that could not be one is answered like an unknown one. */
export function idParam(params: unknown): string {
  const parsed = idParams.safeParse(params);
  if (!parsed.success) throw new AppError(404, 'not_found');
  return parsed.data.id;
}
