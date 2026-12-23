import { useEffect, useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { useLocation, useNavigate } from 'react-router';
import { Button } from '../../components/Button';
import { ErrorNotice, Notice } from '../../components/Notice';
import { Page } from '../../components/Page';
import { Row, Rows } from '../../components/Row';
import { usePerson } from '../auth/Gate';
import { useSignOut } from '../auth/useSignOut';
import styles from './Settings.module.css';

export function Settings() {
  const { t } = useTranslation();
  const { username, isAdmin } = usePerson();
  const location = useLocation();
  const navigate = useNavigate();
  const signOut = useSignOut();
  const [passwordChanged] = useState(() => {
    const state = location.state as { passwordChanged?: boolean } | null;
    return state?.passwordChanged === true;
  });

  // The browser keeps the state of an address; left there, a reload would say it again.
  useEffect(() => {
    if (location.state) void navigate('.', { replace: true, state: null });
  }, [location.state, navigate]);

  return (
    <Page title={t('settings.title')}>
      {passwordChanged && <Notice tone="done">{t('password.changed')}</Notice>}
      <Rows>
        <Row title={t('password.changeTitle')} to="/settings/password" />
        {isAdmin && <Row title={t('people.title')} to="/people" />}
      </Rows>
      <section className={styles.account}>
        <p>{t('settings.signedInAs', { username })}</p>
        {signOut.isError && <ErrorNotice error={signOut.error} />}
        <Button busy={signOut.isPending} onClick={() => signOut.mutate()}>
          {t('settings.signOut')}
        </Button>
      </section>
      <section className={styles.credits}>
        <h2>{t('settings.credits')}</h2>
        <p>
          <Trans
            i18nKey="settings.exerciseData"
            components={{ site: <a href="https://movekit.com" target="_blank" rel="noreferrer" /> }}
          />
        </p>
      </section>
    </Page>
  );
}
