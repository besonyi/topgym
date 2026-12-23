import type { ParseKeys } from 'i18next';
import { useTranslation } from 'react-i18next';
import { Link, useLocation } from 'react-router';
import { ExercisesIcon, HomeIcon, ProgramsIcon, SettingsIcon } from './icons';
import styles from './TabBar.module.css';

interface Tab {
  to: string;
  label: ParseKeys;
  Icon: () => React.JSX.Element;
  /** Screens that are reached from this tab but do not start with its path. */
  also?: string[];
}

const TABS: Tab[] = [
  { to: '/', label: 'tabs.home', Icon: HomeIcon, also: ['/history'] },
  { to: '/programs', label: 'tabs.programs', Icon: ProgramsIcon },
  { to: '/exercises', label: 'tabs.exercises', Icon: ExercisesIcon },
  { to: '/settings', label: 'tabs.settings', Icon: SettingsIcon, also: ['/people'] },
];

const isAt = (pathname: string, { to, also = [] }: Tab) =>
  pathname === to || [...(to === '/' ? [] : [to]), ...also].some((path) => `${pathname}/`.startsWith(`${path}/`));

export function TabBar() {
  const { t } = useTranslation();
  const { pathname } = useLocation();
  return (
    <nav className={styles.bar} aria-label={t('tabs.label')}>
      {TABS.map((tab) => (
        <Link key={tab.to} to={tab.to} className={styles.tab} aria-current={isAt(pathname, tab) ? 'page' : undefined}>
          <tab.Icon />
          {t(tab.label)}
        </Link>
      ))}
    </nav>
  );
}
