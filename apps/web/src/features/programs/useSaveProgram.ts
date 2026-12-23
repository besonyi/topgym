import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { NewProgramInput, ProgramInput, ProgramUpdate, ProgramView } from '@topgym/shared';
import { useRef } from 'react';
import { api, hasCode, NetworkError } from '../../api';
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

/** Saves a draft; safe to repeat after a lost answer, also when the draft was changed in between. */
export function useSaveProgram({ id, version }: DraftOrigin) {
  const client = useQueryClient();
  const unanswered = useRef<ProgramInput[]>([]);
  return useMutation({
    mutationFn: (input: ProgramInput) =>
      version === undefined
        ? create(id, input, unanswered.current)
        : update(id, input, version, unanswered.current),
    onSuccess: (program) => storeProgram(client, program),
    onError: (error, input) => {
      if (error instanceof NetworkError) unanswered.current.push(input);
    },
  });
}
