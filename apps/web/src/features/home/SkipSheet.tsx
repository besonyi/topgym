import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { PlannedWorkoutView, ProgramView, SkipInput } from '@topgym/shared';
import { useTranslation } from 'react-i18next';
import { api, hasCode, queryKeys } from '../../api';
import { Button } from '../../components/Button';
import { ErrorNotice } from '../../components/Notice';
import { Sheet } from '../../components/Sheet';
import { workoutAfterNext } from './upcoming';

interface SkipSheetProps {
  program: ProgramView;
  /** The one the person sees as next; the API skips no other. */
  planned: PlannedWorkoutView;
  onClose: () => void;
  /** The program is not as it was shown; it is being loaded again. */
  onOutdated: (error: unknown) => void;
}

export function SkipSheet({ program, planned, onClose, onOutdated }: SkipSheetProps) {
  const { t } = useTranslation();
  const client = useQueryClient();
  const skip = useMutation({
    mutationFn: (input: SkipInput) => api<ProgramView>('POST', `/api/programs/${program.id}/skip`, input),
    onSuccess: (skipped) => {
      client.setQueryData<ProgramView[]>(queryKeys.programs, (programs) =>
        programs?.map((other) => (other.id === skipped.id ? skipped : other)),
      );
      void client.invalidateQueries({ queryKey: queryKeys.programs });
      onClose();
    },
    onError: async (error) => {
      if (!hasCode(error, 'program_changed', 'program_not_active', 'program_finished', 'not_found')) return;
      await client.invalidateQueries({ queryKey: queryKeys.programs });
      onOutdated(error);
    },
  });

  const after = workoutAfterNext(program);
  let text = t('skip.textLast');
  if (after) text = after.id === planned.id ? t('skip.textSame') : t('skip.text', { next: after.name });

  return (
    <Sheet title={t('skip.title', { name: planned.name })} onClose={onClose}>
      <p>{text}</p>
      {skip.isError && <ErrorNotice error={skip.error} />}
      <Button
        variant="primary"
        busy={skip.isPending}
        onClick={() => skip.mutate({ plannedWorkoutId: planned.id, week: program.week })}
      >
        {t('skip.confirm')}
      </Button>
      <Button onClick={onClose}>{t('common.cancel')}</Button>
    </Sheet>
  );
}
