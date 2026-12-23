import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { NewProgramInput, ProgramInput, ProgramUpdate, ProgramView } from '@topgym/shared';
import { api, ApiError, hasCode } from '../../api';
import { sameContents } from './draft';
import { storeProgram } from './storeProgram';

/** Which program a draft is of: a saved one, or a new one with the id made for it. */
export type DraftOrigin = Pick<ProgramView, 'id' | 'version'> | { id: string; version?: undefined };

const put = (id: string, input: ProgramInput, version: number) =>
  api<ProgramView>('PUT', `/api/programs/${id}`, { ...input, version } satisfies ProgramUpdate);

/**
 * Saves over `version` only. When the program is no longer at that one, the change may be the
 * person's own: this same draft, or one of those in `unanswered`, whose answer was lost.
 */
async function update(id: string, input: ProgramInput, version: number, unanswered: ProgramInput[]) {
  try {
    return await put(id, input, version);
  } catch (error) {
    if (!hasCode(error, 'program_changed')) throw error;
    const current = await api<ProgramView>('GET', `/api/programs/${id}`);
    if (sameContents(current, input)) return current;
    if (unanswered.some((earlier) => sameContents(current, earlier))) return put(id, input, current.version);
    throw error;
  }
}

async function create(id: string, input: ProgramInput, unanswered: ProgramInput[]) {
  const program = await api<ProgramView>('POST', '/api/programs', { ...input, id } satisfies NewProgramInput);
  // Otherwise an earlier try got through, and the draft was changed since. That one made version 1.
  return sameContents(program, input) ? program : update(id, input, 1, unanswered);
}

/**
 * Saves a draft; safe to repeat after a lost answer, also when the draft was changed in between.
 * `unanswered` holds what was sent without an answer. It is changed in place, and has to be given
 * again for as long as the draft lives.
 */
export function useSaveProgram({ id, version }: DraftOrigin, unanswered: ProgramInput[]) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: ProgramInput) => {
      const earlier = [...unanswered];
      // From now on it may get through, and the sign-in may end before its answer is there.
      unanswered.push(input);
      return version === undefined ? create(id, input, earlier) : update(id, input, version, earlier);
    },
    onSuccess: (program) => storeProgram(client, program),
    onError: (error, input) => {
      if (error instanceof ApiError && error.status < 500) unanswered.splice(unanswered.indexOf(input), 1);
    },
  });
}
