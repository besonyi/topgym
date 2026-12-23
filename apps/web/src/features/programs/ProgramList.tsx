import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ProgramView } from '@topgym/shared';
import { useEffect, useId, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocation, useNavigate } from 'react-router';
import { api, queries } from '../../api';
import { ButtonLink } from '../../components/Button';
import { Loading } from '../../components/Loading';
import { ErrorNotice, Notice } from '../../components/Notice';
import { Page } from '../../components/Page';
import { Row, Rows } from '../../components/Row';
import { nextWorkout } from '../home/upcoming';
import styles from './ProgramList.module.css';
import { ProgramSheet } from './ProgramSheet';
import { storeProgram } from './storeProgram';

/** What the editor says when it comes here after saving. */
interface Saved {
  id: string;
  isNew: boolean;
}

/** All programs of the person, by what can be done with them. */
export function ProgramList() {
  const { t } = useTranslation();
  const programs = useQuery(queries.programs);
  const [open, setOpen] = useState<ProgramView | null>(null);
  const saved = useSaved();

  const detail = (program: ProgramView): string => {
    const { status, week, weeks, plannedWorkouts, nextPlannedWorkoutId } = program;
    const length = t('programs.weeks', { count: weeks });
    if (status === 'active') return t('programs.activeDetail', { week, weeks, next: nextWorkout(program)?.planned.name });
    if (status === 'finished') return length;
    if (nextPlannedWorkoutId) return t('programs.pausedDetail', { week, weeks });
    return t('programs.newDetail', {
      weeks: length,
      workouts: t('programs.workouts', { count: plannedWorkouts.length }),
    });
  };
  const section = (status: ProgramView['status'], title: string) => {
    const listed = programs.data!.filter((program) => program.status === status);
    if (listed.length === 0) return null;
    return (
      <Section title={title}>
        {listed.map((program) => (
          <Row key={program.id} title={program.name} detail={detail(program)} onClick={() => setOpen(program)} />
        ))}
      </Section>
    );
  };
  const justSaved = programs.data?.find(({ id }) => id === saved?.id);

  return (
    <Page
      title={t('tabs.programs')}
      floor={
        <ButtonLink variant="primary" to="/programs/new">
          {t('home.createProgram')}
        </ButtonLink>
      }
    >
      {justSaved && <SavedNotice program={justSaved} isNew={saved!.isNew} />}
      {programs.isError && (
        <ErrorNotice error={programs.error} onRetry={() => void programs.refetch()} retrying={programs.isFetching} />
      )}
      {programs.isPending && <Loading />}
      {programs.data?.length === 0 && <p>{t('programs.empty')}</p>}
      {programs.data && section('active', t('programs.active'))}
      {programs.data && section('inactive', t('programs.inactive'))}
      {programs.data && section('finished', t('programs.finished'))}
      {open && <ProgramSheet program={open} onClose={() => setOpen(null)} />}
    </Page>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className={styles.section}>
      <h2 id={id}>{title}</h2>
      <Rows>{children}</Rows>
    </section>
  );
}

/** Read once: the browser keeps the state of an address, and a reload would say it again. */
function useSaved(): Saved | undefined {
  const location = useLocation();
  const navigate = useNavigate();
  const [saved] = useState(() => (location.state as { saved?: Saved } | null)?.saved);
  useEffect(() => {
    if (location.state) void navigate('.', { replace: true, state: null });
  }, [location.state, navigate]);
  return saved;
}

/** A new program does nothing until it is activated, so that is offered right away. */
function SavedNotice({ program, isNew }: { program: ProgramView; isNew: boolean }) {
  const { t } = useTranslation();
  const client = useQueryClient();
  const activate = useMutation({
    mutationFn: () => api<ProgramView>('POST', `/api/programs/${program.id}/activate`),
    onSuccess: (active) => storeProgram(client, active),
  });
  const { name, status } = program;
  if (!isNew || status !== 'inactive') return <Notice tone="done">{t('programs.saved', { name })}</Notice>;
  return (
    <>
      <Notice
        tone="done"
        action={{ label: t('programs.activate'), onClick: () => activate.mutate(), busy: activate.isPending }}
      >
        {t('programs.savedNew', { name })}
      </Notice>
      {activate.isError && <ErrorNotice error={activate.error} />}
    </>
  );
}
