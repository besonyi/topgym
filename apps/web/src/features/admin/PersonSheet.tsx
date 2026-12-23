import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { AdminPerson, TemporaryPassword, UpdatePersonInput } from '@topgym/shared';
import { useTranslation } from 'react-i18next';
import { api, queryKeys } from '../../api';
import { Button } from '../../components/Button';
import { ErrorNotice } from '../../components/Notice';
import { Sheet } from '../../components/Sheet';
import styles from './admin.module.css';
import { useShowTemporaryPassword } from './TemporaryPassword';

interface PersonSheetProps {
  person: AdminPerson;
  onClose: () => void;
}

/** What the admin can do with one account, each with what it leads to. */
export function PersonSheet({ person: { id, username, disabled }, onClose }: PersonSheetProps) {
  const { t } = useTranslation();
  const client = useQueryClient();
  const showTemporaryPassword = useShowTemporaryPassword();
  const reset = useMutation({
    mutationFn: () => api<TemporaryPassword>('POST', `/api/admin/people/${id}/reset-password`, undefined, { keep: true }),
    onSuccess: ({ temporaryPassword }) => {
      onClose();
      showTemporaryPassword({ username, password: temporaryPassword });
    },
  });
  const turn = useMutation({
    mutationFn: (input: UpdatePersonInput) => api<void>('PATCH', `/api/admin/people/${id}`, input),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: queryKeys.people });
      onClose();
    },
  });
  const busy = reset.isPending || turn.isPending;
  /** One at a time, so that what went wrong is always about the latest. */
  const run = (action: () => void) => {
    if (busy) return;
    reset.reset();
    turn.reset();
    action();
  };
  const error = reset.error ?? turn.error;

  return (
    <Sheet title={username} onClose={onClose}>
      <div className={styles.action}>
        <Button busy={reset.isPending} onClick={() => run(() => reset.mutate())}>
          {t('people.reset')}
        </Button>
        <p>{t('people.resetText')}</p>
      </div>
      <div className={styles.action}>
        <Button busy={turn.isPending} onClick={() => run(() => turn.mutate({ disabled: !disabled }))}>
          {disabled ? t('people.turnOn') : t('people.turnOff')}
        </Button>
        <p>{disabled ? t('people.turnOnText') : t('people.turnOffText')}</p>
      </div>
      {error && <ErrorNotice error={error} />}
      <Button onClick={onClose}>{t('common.cancel')}</Button>
    </Sheet>
  );
}
