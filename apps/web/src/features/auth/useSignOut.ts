import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router';
import { api } from '../../api';
import { changePerson } from '../../queryClient';

/** Whoever signs in next starts at Home. */
export function useSignOut() {
  const client = useQueryClient();
  const navigate = useNavigate();
  return useMutation({
    mutationFn: () => api<void>('POST', '/api/auth/sign-out'),
    onSuccess: () => {
      changePerson(client, null);
      return navigate('/', { replace: true });
    },
  });
}
