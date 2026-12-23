import { useQuery } from '@tanstack/react-query';
import type { AdminPerson } from '@topgym/shared';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { queries } from '../../api';
import { Button } from '../../components/Button';
import { Loading } from '../../components/Loading';
import { ErrorNotice } from '../../components/Notice';
import { Page } from '../../components/Page';
import { Row, Rows } from '../../components/Row';
import { usePerson } from '../auth/Gate';
import { NotFound } from '../Problems';
import { AddPersonSheet } from './AddPersonSheet';
import { PersonSheet } from './PersonSheet';

/** For anyone else this page does not exist, as in the API. */
export function People() {
  return usePerson().isAdmin ? <PeopleList /> : <NotFound />;
}

function PeopleList() {
  const { t } = useTranslation();
  const me = usePerson();
  const people = useQuery(queries.people);
  const [open, setOpen] = useState<'add' | AdminPerson | null>(null);
  const close = () => setOpen(null);

  const detail = ({ disabled, mustChangePassword }: AdminPerson) => {
    if (disabled) return t('people.off');
    return mustChangePassword ? t('people.pending') : undefined;
  };

  return (
    <Page
      title={t('people.title')}
      back="/settings"
      floor={
        <Button variant="primary" onClick={() => setOpen('add')}>
          {t('people.add')}
        </Button>
      }
    >
      {people.isPending && <Loading />}
      {people.isError && (
        <ErrorNotice error={people.error} onRetry={() => void people.refetch()} retrying={people.isFetching} />
      )}
      {people.data && (
        <Rows>
          {people.data.map((person) =>
            // Resetting the own password would sign the admin out: losing the answer locks them out.
            person.id === me.id ? (
              <Row key={person.id} title={person.username} detail={t('people.you')} to="/settings/password" />
            ) : (
              <Row key={person.id} title={person.username} detail={detail(person)} onClick={() => setOpen(person)} />
            ),
          )}
        </Rows>
      )}
      {open === 'add' && <AddPersonSheet onClose={close} />}
      {open && open !== 'add' && <PersonSheet person={open} onClose={close} />}
    </Page>
  );
}
