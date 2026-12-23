import { useMutation, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router';
import { api } from '../../api';
import { changePerson } from '../../queryClient';
import { useUnsavedStore } from '../../unsavedWork';

const SIGN_OUT = ['sign-out'];

/** Whether the person asked to sign out and the answer is still to come. */
export const isSigningOut = (client: QueryClient): boolean => client.isMutating({ mutationKey: SIGN_OUT }) > 0;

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
    onSuccess: () => {
      unsaved.forget();
      changePerson(client, null);
      return navigate('/', { replace: true });
    },
  });
}
