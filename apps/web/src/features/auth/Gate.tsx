import { useQuery, useQueryClient } from '@tanstack/react-query';
import { createContext, use, useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Outlet, useNavigate } from 'react-router';
import type { Person } from '@topgym/shared';
import { queries } from '../../api';
import { Loading } from '../../components/Loading';
import { ErrorNotice } from '../../components/Notice';
import { Page } from '../../components/Page';
import { forgetPerson } from '../../queryClient';
import { FirstPassword } from './FirstPassword';
import { SignIn } from './SignIn';

const PersonContext = createContext<Person | null>(null);

/** The signed-in person, on every screen behind the gate. */
export function usePerson(): Person {
  const person = use(PersonContext);
  if (!person) throw new Error('usePerson is for screens behind the gate');
  return person;
}

/**
 * Lets nobody past who is not signed in or still has a temporary password. The address stays, so
 * the same person goes on where they were.
 */
export function Gate() {
  const { t } = useTranslation();
  const { data: person, error, isFetching, refetch } = useQuery(queries.me);
  const id = person?.id;
  const lastId = useRef<string>(undefined);
  const navigate = useNavigate();
  const client = useQueryClient();

  useEffect(() => {
    if (!id) return;
    // What someone else had open is not theirs.
    if (lastId.current && lastId.current !== id) void navigate('/', { replace: true });
    lastId.current = id;
  }, [id, navigate]);

  useEffect(() => {
    if (person === null) forgetPerson(client);
  }, [person, client]);

  if (person === undefined) {
    return (
      <Page
        title={t('app.name')}
        hideTitle={!error}
        floor={error && <ErrorNotice error={error} onRetry={() => void refetch()} retrying={isFetching} />}
      >
        {!error && <Loading />}
      </Page>
    );
  }
  if (person === null) return <SignIn />;
  if (person.mustChangePassword) return <FirstPassword person={person} />;
  return (
    <PersonContext value={person}>
      <Outlet />
    </PersonContext>
  );
}
