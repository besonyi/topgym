import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { Person, SignInInput } from '@topgym/shared';
import { useTranslation } from 'react-i18next';
import { api, queryKeys } from '../../api';
import { Button } from '../../components/Button';
import { Field } from '../../components/Field';
import { ErrorNotice } from '../../components/Notice';
import { Page } from '../../components/Page';
import { useForm } from '../../components/useForm';
import styles from './auth.module.css';
import { Barbell } from './Barbell';

export function SignIn() {
  const { t } = useTranslation();
  const client = useQueryClient();
  const signIn = useMutation({
    mutationFn: (input: SignInInput) => api<Person>('POST', '/api/auth/sign-in', input),
    onSuccess: async (person) => {
      // An answer still on its way was asked for without this sign-in.
      await client.cancelQueries({ queryKey: queryKeys.me });
      client.setQueryData(queryKeys.me, person);
    },
  });
  const { errors, form } = useForm(
    ['username', 'password'],
    ({ username, password }) => ({
      ...(!username.trim() && { username: t('signIn.usernameMissing') }),
      ...(!password && { password: t('signIn.passwordMissing') }),
    }),
    (values) => signIn.mutate(values),
  );

  return (
    <Page
      title={t('app.name')}
      hideTitle
      floor={
        <form {...form} className={styles.form}>
          <Field
            label={t('signIn.username')}
            name="username"
            autoComplete="username"
            enterKeyHint="next"
            error={errors.username}
          />
          <Field
            label={t('signIn.password')}
            name="password"
            type="password"
            autoComplete="current-password"
            enterKeyHint="go"
            error={errors.password}
          />
          {signIn.isError && <ErrorNotice error={signIn.error} />}
          <Button type="submit" variant="primary" busy={signIn.isPending}>
            {t('signIn.submit')}
          </Button>
        </form>
      }
    >
      {/* The hidden title says the name already. */}
      <div className={styles.brand} aria-hidden="true">
        <p>{t('app.name')}</p>
        <Barbell />
      </div>
    </Page>
  );
}
