import { useMutation, useQueryClient } from '@tanstack/react-query';
import { passwordSchema, type ChangePasswordInput, type Person } from '@topgym/shared';
import { useTranslation } from 'react-i18next';
import { api, NetworkError, queryKeys } from '../../api';
import { Button } from '../../components/Button';
import { Field } from '../../components/Field';
import { ErrorNotice } from '../../components/Notice';
import { useForm } from '../../components/useForm';
import styles from './auth.module.css';

interface PasswordFormProps {
  person: Person;
  /** What the field for the password so far is called. */
  currentLabel: string;
  onChanged?: () => void;
}

export function PasswordForm({ person, currentLabel, onChanged }: PasswordFormProps) {
  const { t } = useTranslation();
  const client = useQueryClient();
  const change = useMutation({
    mutationFn: (input: ChangePasswordInput) => api<void>('POST', '/api/me/password', input),
    onSuccess: () => {
      client.setQueryData<Person | null>(queryKeys.me, (me) => me && { ...me, mustChangePassword: false });
      onChanged?.();
    },
    onError: (error) => {
      // It may have been changed and only the answer lost; then the temporary one is gone.
      if (error instanceof NetworkError) void client.invalidateQueries({ queryKey: queryKeys.me });
    },
  });

  const wrongWithNext = (current: string, next: string) => {
    const parsed = passwordSchema.safeParse(next);
    if (!parsed.success) return t(parsed.error.issues[0].code === 'too_big' ? 'password.tooLong' : 'password.tooShort');
    return next === current ? t('password.same') : undefined;
  };
  const { errors, form } = useForm(
    ['current', 'next'],
    ({ current, next }) => ({
      current: current ? undefined : t('password.currentMissing'),
      next: wrongWithNext(current, next),
    }),
    (values) => change.mutate(values),
  );

  return (
    <form {...form} className={styles.form}>
      {/* Tells the phone's password manager whose password this is. */}
      <input type="text" name="username" autoComplete="username" value={person.username} readOnly hidden />
      <Field
        label={currentLabel}
        name="current"
        type="password"
        autoComplete="current-password"
        enterKeyHint="next"
        error={errors.current}
      />
      <Field
        label={t('password.next')}
        name="next"
        type="password"
        autoComplete="new-password"
        enterKeyHint="done"
        hint={t('password.nextHint')}
        error={errors.next}
      />
      {change.isError && (
        <ErrorNotice
          error={change.error}
          texts={{ wrong_credentials: 'password.wrong', network: 'password.lost' }}
        />
      )}
      <Button type="submit" variant="primary" busy={change.isPending}>
        {t('password.submit')}
      </Button>
    </form>
  );
}
