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
  isMe: boolean;
  onClose: () => void;
}

/** What the admin can do with one account, each with what it leads to. */
export function PersonSheet({ person: { id, username, disabled }, isMe, onClose }: PersonSheetProps) {
  const { t } = useTranslation();
  const client = useQueryClient();
  const showTemporaryPassword = useShowTemporaryPassword();
  const reset = useMutation({
    mutationFn: () => api<TemporaryPassword>('POST', `/api/admin/people/${id}/reset-password`),
    onSuccess: ({ temporaryPassword }) => {
      onClose();
      showTemporaryPassword({ username, password: temporaryPassword, own: isMe });
    },
  });
  const turn = useMutation({
    mutationFn: (input: UpdatePersonInput) => api<void>('PATCH', `/api/admin/people/${id}`, input),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: queryKeys.people });
      onClose();
    },
  });
  const error = reset.error ?? turn.error;
  const busy = reset.isPending || turn.isPending;

  return (
    <Sheet title={username} onClose={onClose}>
      <div className={styles.action}>
        <Button busy={reset.isPending} onClick={() => !busy && reset.mutate()}>
          {t('people.reset')}
        </Button>
        <p>{isMe ? t('people.resetOwnText') : t('people.resetText')}</p>
      </div>
      {!isMe && (
        <div className={styles.action}>
          <Button busy={turn.isPending} onClick={() => !busy && turn.mutate({ disabled: !disabled })}>
            {disabled ? t('people.turnOn') : t('people.turnOff')}
          </Button>
          <p>{disabled ? t('people.turnOnText') : t('people.turnOffText')}</p>
        </div>
      )}
      {error && <ErrorNotice error={error} />}
      <Button onClick={onClose}>{t('common.cancel')}</Button>
    </Sheet>
  );
}
