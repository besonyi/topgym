import { useQuery, useQueryClient } from '@tanstack/react-query';
import { createContext, use, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Outlet, useNavigate } from 'react-router';
import type { Person } from '@topgym/shared';
import { queries } from '../../api';
import { Loading } from '../../components/Loading';
import { ErrorNotice } from '../../components/Notice';
import { Page } from '../../components/Page';
import { forgetPerson } from '../../queryClient';
import { useSignInNumber } from '../../signInScope';
import { useUnsavedStore } from '../../unsavedWork';
import { FirstPassword } from './FirstPassword';
import { SignIn } from './SignIn';
import { isSigningOut, staySignedIn } from './useSignOut';

const PersonContext = createContext<Person | null>(null);

/** The signed-in person, on every screen behind the gate. */
export function usePerson(): Person {
  const person = use(PersonContext);
  if (!person) throw new Error('usePerson is for screens behind the gate');
  return person;
}

/**
 * Lets nobody past who is not signed in or still has a temporary password. The address stays, so
 * the same person goes on where they were, with what they had not saved yet.
 */
export function Gate() {
  const { t } = useTranslation();
  const { data: person, dataUpdatedAt, error, isFetching, refetch } = useQuery(queries.me);
  const client = useQueryClient();
  const navigate = useNavigate();
  const unsaved = useUnsavedStore();
  const id = person === undefined ? undefined : (person?.id ?? null);
  const signIn = useSignInNumber();
  /** Whose screens are there, and since which sign-in: everything loaded belongs to that one. */
  const [shown, setShown] = useState<{ id: string | null; signIn: number }>();
  const outdated = id !== shown?.id || signIn !== shown?.signIn;
  const lastId = useRef<string>(undefined);

  // The render before this showed nothing, so no screen is left to load again what is forgotten here.
  // Not a layout effect: those run before a screen that asks about unsaved changes has let go of the
  // router, and it would keep the next person on this address.
  useEffect(() => {
    if (id === undefined || !outdated) return;
    const leaving = id === null && isSigningOut(client);
    forgetPerson(client);
    setShown({ id, signIn });
    if (leaving) {
      unsaved.forget();
      void navigate('/', { replace: true });
    }
    if (id === null) return;
    unsaved.openFor(id);
    // What someone else had open is not theirs.
    if (lastId.current && lastId.current !== id) void navigate('/', { replace: true });
    lastId.current = id;
  }, [id, signIn, outdated, client, navigate, unsaved]);

  // Each answer that they are signed in, also when it is the same as before.
  useEffect(() => {
    if (id) staySignedIn(client);
  }, [id, dataUpdatedAt, client]);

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
  if (outdated) return null;
  if (person === null) return <SignIn />;
  if (person.mustChangePassword) return <FirstPassword person={person} />;
  return (
    <PersonContext value={person}>
      <Outlet />
    </PersonContext>
  );
}
