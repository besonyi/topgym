import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import { Page } from '../../components/Page';
import { usePerson } from '../auth/Gate';
import { PasswordForm } from '../auth/PasswordForm';

export function ChangePassword() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  return (
    <Page
      title={t('password.changeTitle')}
      back="/settings"
      floor={
        <PasswordForm
          person={usePerson()}
          currentLabel={t('password.current')}
          onChanged={() => void navigate('/settings', { replace: true, state: { passwordChanged: true } })}
        />
      }
    >
      <p>{t('password.changeText')}</p>
    </Page>
  );
}
