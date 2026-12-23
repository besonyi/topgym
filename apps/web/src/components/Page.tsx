import { useEffect, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { BackIcon } from './icons';
import styles from './Page.module.css';

interface PageProps {
  title: string;
  /** For a screen that says what it is by itself; screen readers still get the title. */
  hideTitle?: boolean;
  /** The screen above this one. An app on the home screen has no back button of its own. */
  back?: string;
  /** The main actions. They stay at the bottom, within reach of the thumb, while the rest scrolls. */
  floor?: ReactNode;
  children?: ReactNode;
}

/** The frame of every screen: a title, what it shows, and the floor with what to do. */
export function Page({ title, hideTitle, back, floor, children }: PageProps) {
  const { t } = useTranslation();
  useEffect(() => {
    document.title = `${title} | ${t('app.name')}`;
  }, [title, t]);
  return (
    <>
      <main className={styles.page}>
        {back && (
          <Link to={back} className={styles.back}>
            <BackIcon />
            {t('common.back')}
          </Link>
        )}
        <h1 className={hideTitle ? 'visually-hidden' : styles.title}>{title}</h1>
        {children}
      </main>
      {floor && <div className={styles.floor}>{floor}</div>}
    </>
  );
}
