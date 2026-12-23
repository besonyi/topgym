import { useMutation, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router';
import { api, queryKeys } from '../../api';
import { changePerson } from '../../queryClient';
import { useUnsavedStore } from '../../unsavedWork';

const SIGN_OUT = ['sign-out'];

const signOuts = (client: QueryClient) => client.getMutationCache().findAll({ mutationKey: SIGN_OUT });

/** Whether the person asked to sign out, and nothing has shown since that they still are signed in. */
export const isSigningOut = (client: QueryClient): boolean => signOuts(client).length > 0;

/** They are signed in after all, so a sign-out that failed is over. */
export function staySignedIn(client: QueryClient): void {
  for (const signOut of signOuts(client)) if (signOut.state.status === 'error') client.getMutationCache().remove(signOut);
}

/**
 * Whoever signs in next starts at Home, and nothing unsaved comes back. If the sign-in ends before
 * the answer is there, nothing of this runs any more, and the gate does the same instead.
 */
export function useSignOut() {
  const client = useQueryClient();
  const navigate = useNavigate();
  const unsaved = useUnsavedStore();
  return useMutation({
    mutationKey: SIGN_OUT,
    mutationFn: () => api<void>('POST', '/api/auth/sign-out'),
    // Kept for `isSigningOut`, also when its button is gone.
    gcTime: Infinity,
    onSuccess: () => {
      unsaved.forget();
      changePerson(client, null);
      return navigate('/', { replace: true });
    },
    // It may have worked, and only the answer is missing.
    onError: () => void client.invalidateQueries({ queryKey: queryKeys.me }),
  });
}
