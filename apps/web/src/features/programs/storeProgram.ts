import type { QueryClient } from '@tanstack/react-query';
import type { ProgramView } from '@topgym/shared';
import { queryKeys } from '../../api';

/** Shows a program as the API just answered with it, and loads the list again for its order. */
export function storeProgram(client: QueryClient, program: ProgramView): void {
  client.setQueryData(queryKeys.program(program.id), program);
  client.setQueryData<ProgramView[]>(queryKeys.programs, (programs) => {
    if (!programs?.some(({ id }) => id === program.id)) return programs && [...programs, program];
    return programs.map((other) => (other.id === program.id ? program : other));
  });
  void client.invalidateQueries({ queryKey: queryKeys.programs });
}
