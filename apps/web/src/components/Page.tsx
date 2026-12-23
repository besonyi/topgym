import { useEffect, useLayoutEffect, useRef, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useLocation } from 'react-router';
import { BackIcon } from './icons';
import styles from './Page.module.css';

interface PageProps {
  title: string;
  /** For a screen that says what it is by itself; screen readers still get the title. */
  hideTitle?: boolean;
  /** The screen above this one. An app on the home screen has no back button of its own. */
  back?: string;
  /** For the screen used between two sets: closer together, and with larger controls. */
  dense?: boolean;
  /** Controls above the title, in place of `back`. */
  header?: ReactNode;
  /** Any tap on the screen or its sheets. */
  onTap?: () => void;
  /** The main actions. They stay at the bottom, within reach of the thumb, while the rest scrolls. */
  floor?: ReactNode;
  children?: ReactNode;
}

/** The frame of every screen: a title, what it shows, and the floor with what to do. */
export function Page({ title, hideTitle, back, dense, header, onTap, floor, children }: PageProps) {
  const { t } = useTranslation();
  useEffect(() => {
    document.title = `${title} | ${t('app.name')}`;
  }, [title, t]);

  const heading = useRef<HTMLHeadingElement>(null);
  const { pathname } = useLocation();
  // A new screen: screen readers start at its title, and Tab goes on from there.
  useEffect(() => heading.current?.focus({ preventScroll: true }), [pathname]);

  return (
    <main className={`${styles.main} ${dense ? styles.dense : ''}`} onClickCapture={onTap}>
      <div className={styles.page}>
        {header}
        {back && (
          <Link to={back} className={styles.back}>
            <BackIcon />
            {t('common.back')}
          </Link>
        )}
        <h1 ref={heading} tabIndex={-1} className={hideTitle ? 'visually-hidden' : styles.title}>
          {title}
        </h1>
        {children}
      </div>
      {floor && <Floor>{floor}</Floor>}
    </main>
  );
}

function Floor({ children }: { children: ReactNode }) {
  const floor = useRef<HTMLDivElement>(null);
  // What gets the focus is scrolled clear of the floor, which is as high as its buttons are.
  useLayoutEffect(() => {
    const element = floor.current!;
    const root = document.documentElement.style;
    const measure = () => {
      const covers = getComputedStyle(element).position === 'sticky';
      root.setProperty('--floor-height', covers ? `${element.offsetHeight}px` : '0px');
    };
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    // Whether it covers anything can change with the height of the screen alone.
    window.addEventListener('resize', measure);
    return () => {
      window.removeEventListener('resize', measure);
      observer.disconnect();
      root.removeProperty('--floor-height');
    };
  }, []);
  return (
    <div ref={floor} className={styles.floor}>
      {children}
    </div>
  );
}
