import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { errorText, type ErrorTexts } from '../i18n/errorText';
import { Button } from './Button';
import { DoneIcon, ProblemIcon } from './icons';
import styles from './Notice.module.css';

interface NoticeProps {
  tone: 'problem' | 'done';
  children: ReactNode;
  action?: { label: string; onClick: () => void; busy?: boolean };
}

/** One sentence about what just happened, read out by screen readers. */
export function Notice({ tone, children, action }: NoticeProps) {
  const Icon = tone === 'problem' ? ProblemIcon : DoneIcon;
  return (
    <div className={styles.notice}>
      <div role={tone === 'problem' ? 'alert' : 'status'} className={styles.message}>
        <Icon />
        <p>{children}</p>
      </div>
      {action && (
        <Button onClick={action.onClick} busy={action.busy}>
          {action.label}
        </Button>
      )}
    </div>
  );
}

interface ErrorNoticeProps {
  /** What a query or mutation failed with. */
  error: unknown;
  /** Only where nothing else on the screen tries again. */
  onRetry?: () => void;
  retrying?: boolean;
  /** This screen's own words for some codes. */
  texts?: ErrorTexts;
}

export function ErrorNotice({ error, onRetry, retrying, texts }: ErrorNoticeProps) {
  const { t } = useTranslation();
  return (
    <Notice
      tone="problem"
      action={onRetry && { label: t('common.retry'), onClick: onRetry, busy: retrying }}
    >
      {errorText(t, error, texts)}
    </Notice>
  );
}
