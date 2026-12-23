import { useMutation, useQueryClient } from '@tanstack/react-query';
import { usernameSchema, type CreatePersonInput, type TemporaryPassword } from '@topgym/shared';
import { useTranslation } from 'react-i18next';
import { api, queryKeys } from '../../api';
import { Button } from '../../components/Button';
import { Field } from '../../components/Field';
import { ErrorNotice } from '../../components/Notice';
import { Sheet } from '../../components/Sheet';
import { useForm } from '../../components/useForm';
import styles from './admin.module.css';
import { useShowTemporaryPassword } from './TemporaryPassword';

export function AddPersonSheet({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const client = useQueryClient();
  const showTemporaryPassword = useShowTemporaryPassword();
  const add = useMutation({
    mutationFn: (input: CreatePersonInput) =>
      api<TemporaryPassword>('POST', '/api/admin/people', input, { keep: true }),
    onSuccess: ({ temporaryPassword }, { username }) => {
      onClose();
      showTemporaryPassword({ username, password: temporaryPassword });
    },
    // If only the answer was lost, the person is in the list, and a reset gives a new password.
    onError: () => client.invalidateQueries({ queryKey: queryKeys.people }),
  });
  const { errors, form } = useForm(
    ['username'],
    ({ username }) => (usernameSchema.safeParse(username).success ? {} : { username: t('people.usernameHint') }),
    ({ username }) => add.mutate({ username: usernameSchema.parse(username) }),
  );

  return (
    <Sheet title={t('people.add')} onClose={onClose}>
      <p>{t('people.addText')}</p>
      <form {...form} className={styles.form}>
        <Field
          label={t('people.username')}
          name="username"
          autoComplete="off"
          enterKeyHint="done"
          hint={t('people.usernameHint')}
          error={errors.username}
        />
        {add.isError && <ErrorNotice error={add.error} texts={{ network: 'people.addLost' }} />}
        <Button type="submit" variant="primary" busy={add.isPending}>
          {t('people.create')}
        </Button>
        <Button onClick={onClose}>{t('common.cancel')}</Button>
      </form>
    </Sheet>
  );
}
