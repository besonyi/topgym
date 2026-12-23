import type { Person } from '@topgym/shared';
import { useTranslation } from 'react-i18next';
import { Page } from '../../components/Page';
import { useLeftSets } from '../workout/personSets';
import { PasswordForm } from './PasswordForm';
import { SignOutButton } from './SignOutButton';

/** All that someone with a temporary password can do is replace it, or sign out. */
export function FirstPassword({ person }: { person: Person }) {
  const { t } = useTranslation();
  // They are sent once the password is chosen.
  const sets = useLeftSets(person.id);
  return (
    <Page
      title={t('password.chooseTitle')}
      floor={
        <>
          <PasswordForm person={person} currentLabel={t('password.temporary')} />
          <SignOutButton sets={sets} />
        </>
      }
    >
      <p>{t('password.chooseText')}</p>
    </Page>
  );
}
