import { useQueryClient } from '@tanstack/react-query';
import { createContext, use, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { queryKeys } from '../../api';
import { Button } from '../../components/Button';
import { Sheet } from '../../components/Sheet';
import styles from './admin.module.css';

interface Shown {
  username: string;
  password: string;
  /** The admin's own: resetting it has already ended their sign-in. */
  own: boolean;
}

const ShowContext = createContext<(shown: Shown) => void>(() => {});

/** Shows a temporary password until it is saved, whatever happens to the screen behind it. */
export const useShowTemporaryPassword = () => use(ShowContext);

/**
 * Above the gate, because the API gives a temporary password only once: when the sign-in ends
 * meanwhile, as it does after resetting the own password, it must stay on screen.
 */
export function TemporaryPasswordProvider({ children }: { children: ReactNode }) {
  const [shown, setShown] = useState<Shown | null>(null);
  const client = useQueryClient();
  const close = () => {
    setShown(null);
    void client.invalidateQueries({ queryKey: queryKeys.people });
    void client.invalidateQueries({ queryKey: queryKeys.me });
  };
  return (
    <ShowContext value={setShown}>
      {children}
      {shown && <TemporaryPasswordSheet {...shown} onClose={close} />}
    </ShowContext>
  );
}

function TemporaryPasswordSheet({ username, password, own, onClose }: Shown & { onClose: () => void }) {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);
  // Without permission to copy, the password can still be selected by hand.
  const copy = () => navigator.clipboard.writeText(password).then(() => setCopied(true), () => {});
  return (
    <Sheet title={t('people.temporaryTitle', { username })} dismissible={false} onClose={onClose}>
      <p>{own ? t('people.temporaryOwnText') : t('people.temporaryText')}</p>
      <p className={styles.password}>{password}</p>
      <Button onClick={() => void copy()}>{copied ? t('people.copied') : t('people.copy')}</Button>
      <Button variant="primary" onClick={onClose}>
        {t('people.saved')}
      </Button>
    </Sheet>
  );
}
