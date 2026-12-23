import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { ProgramView } from '@topgym/shared';
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { api, hasCode, queryKeys } from '../../api';
import { Button, ButtonLink } from '../../components/Button';
import { ErrorNotice } from '../../components/Notice';
import { Sheet } from '../../components/Sheet';
import styles from './ProgramList.module.css';
import { storeProgram } from './storeProgram';

type Change = 'activate' | 'deactivate' | 'restart';

interface ProgramSheetProps {
  program: ProgramView;
  onClose: () => void;
}

/** What can be done with one program. Restarting and deleting ask first. */
export function ProgramSheet({ program, onClose }: ProgramSheetProps) {
  const { t } = useTranslation();
  const client = useQueryClient();
  const [asking, setAsking] = useState<'restart' | 'delete' | null>(null);
  const { id, name, status, week, nextPlannedWorkoutId, plannedWorkouts } = program;
  const path = `/api/programs/${id}`;

  // The program may have been finished or deleted elsewhere: the list then shows it as it is.
  const onError = () => client.invalidateQueries({ queryKey: queryKeys.programs });
  const change = useMutation({
    mutationFn: (to: Change) => api<ProgramView>('POST', `${path}/${to}`),
    onSuccess: (changed) => {
      storeProgram(client, changed);
      onClose();
    },
    onError,
  });
  const remove = useMutation({
    mutationFn: async () => {
      try {
        await api<void>('DELETE', path);
      } catch (error) {
        // Gone already: an earlier try got through and only its answer was lost.
        if (!hasCode(error, 'not_found')) throw error;
      }
    },
    onSuccess: () => {
      client.setQueryData<ProgramView[]>(queryKeys.programs, (programs) => programs?.filter((other) => other.id !== id));
      void client.invalidateQueries({ queryKey: queryKeys.programs });
      // A workout in progress no longer belongs to it.
      void client.invalidateQueries({ queryKey: queryKeys.workouts });
      onClose();
    },
    onError,
  });
  const error = change.error ?? remove.error;
  const busy = change.isPending || remove.isPending;
  const run = (to: Change) => !busy && change.mutate(to);
  const ask = (what: typeof asking) => {
    change.reset();
    setAsking(what);
  };

  if (asking) {
    const restarts = asking === 'restart';
    return (
      <Sheet
        key={asking}
        title={restarts ? t('programs.restartTitle', { name }) : t('programs.deleteTitle', { name })}
        onClose={onClose}
      >
        <p>{restarts ? t('programs.restartAsk') : t('programs.deleteAsk')}</p>
        {error && <ErrorNotice error={error} />}
        <Button variant="primary" busy={busy} onClick={() => (restarts ? run('restart') : remove.mutate())}>
          {restarts ? t('programs.restartConfirm') : t('programs.deleteConfirm')}
        </Button>
        <Button onClick={onClose}>{t('common.cancel')}</Button>
      </Sheet>
    );
  }

  const isAtStart = nextPlannedWorkoutId === null || (week === 1 && nextPlannedWorkoutId === plannedWorkouts[0].id);
  return (
    <Sheet title={name} onClose={onClose}>
      <ButtonLink variant="primary" to={`/programs/${id}`}>
        {t('programs.edit')}
      </ButtonLink>
      {status === 'inactive' && (
        <Action text={t('programs.activateText')}>
          <Button busy={busy} onClick={() => run('activate')}>
            {t('programs.activate')}
          </Button>
        </Action>
      )}
      {status === 'active' && (
        <Action text={t('programs.deactivateText')}>
          <Button busy={busy} onClick={() => run('deactivate')}>
            {t('programs.deactivate')}
          </Button>
        </Action>
      )}
      {(status === 'finished' || !isAtStart) && (
        <Action text={t('programs.restartText')}>
          <Button onClick={() => ask('restart')}>{t('programs.restart')}</Button>
        </Action>
      )}
      <Action text={t('programs.deleteText')}>
        <Button onClick={() => ask('delete')}>{t('programs.delete')}</Button>
      </Action>
      {error && <ErrorNotice error={error} />}
      <Button onClick={onClose}>{t('common.cancel')}</Button>
    </Sheet>
  );
}

function Action({ text, children }: { text: string; children: ReactNode }) {
  return (
    <div className={styles.action}>
      {children}
      <p>{text}</p>
    </div>
  );
}
