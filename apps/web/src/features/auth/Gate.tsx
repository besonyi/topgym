import { useQuery, useQueryClient } from '@tanstack/react-query';
import { createContext, use, useLayoutEffect, useRef, useState } from 'react';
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
  const client = useQueryClient();
  const navigate = useNavigate();
  const id = person === undefined ? undefined : (person?.id ?? null);
  /** Whose screens are there: everything loaded belongs to this person. */
  const [shownId, setShownId] = useState<string | null>();
  const lastId = useRef<string>(undefined);

  // The render before this showed nothing, so no screen is left to load again what is forgotten here.
  useLayoutEffect(() => {
    if (id === undefined || id === shownId) return;
    forgetPerson(client);
    setShownId(id);
    if (id === null) return;
    // What someone else had open is not theirs.
    if (lastId.current && lastId.current !== id) void navigate('/', { replace: true });
    lastId.current = id;
  }, [id, shownId, client, navigate]);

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
  if (id !== shownId) return null;
  if (person === null) return <SignIn />;
  if (person.mustChangePassword) return <FirstPassword person={person} />;
  return (
    <PersonContext value={person}>
      <Outlet />
    </PersonContext>
  );
}
