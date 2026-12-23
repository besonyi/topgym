import { useQuery } from '@tanstack/react-query';
import type { ProgramView } from '@topgym/shared';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useParams } from 'react-router';
import { queries } from '../../api';
import { Loading } from '../../components/Loading';
import { ErrorNotice } from '../../components/Notice';
import { Page } from '../../components/Page';
import { useExercisesById } from '../exercises/useExercisesById';
import { ProgramEditor } from './ProgramEditor';

/** `/programs/new` and `/programs/:id`: the editor, once there is what it needs. */
export function ProgramScreen() {
  const { id } = useParams();
  return id === 'new' ? <NewProgram key="new" /> : <SavedProgram key={id} id={id!} />;
}

function NewProgram() {
  const { t } = useTranslation();
  const exercises = useExercisesById();
  // Made once for this draft, so that saving it again cannot create a second program.
  const [id] = useState(() => crypto.randomUUID());
  if (!exercises.data) return <NotYet title={t('editor.newTitle')} waitingFor={[exercises]} />;
  return <ProgramEditor origin={{ id }} exercises={exercises.data} />;
}

function SavedProgram({ id }: { id: string }) {
  const { t } = useTranslation();
  const exercises = useExercisesById();
  const program = useQuery({ ...queries.program(id), staleTime: 0 });
  /** What is being edited. Later answers do not touch it: that would drop the changes. */
  const [opened, setOpened] = useState<ProgramView>();
  // Not what an earlier visit left in the cache: it could only be refused when it is saved.
  if (!opened && program.isSuccess && program.isFetchedAfterMount && !program.isFetching) setOpened(program.data);

  if (!opened || !exercises.data) return <NotYet title={t('editor.editTitle')} waitingFor={[program, exercises]} />;
  return (
    <ProgramEditor
      key={opened.version}
      origin={opened}
      program={opened}
      exercises={exercises.data}
      onReloaded={setOpened}
    />
  );
}

interface NotYetProps {
  title: string;
  waitingFor: { error: unknown; isError: boolean; isFetching: boolean; refetch: () => unknown }[];
}

function NotYet({ title, waitingFor }: NotYetProps) {
  const failed = waitingFor.filter(({ isError }) => isError);
  return (
    <Page title={title} back="/programs">
      {failed.length === 0 ? (
        <Loading />
      ) : (
        <ErrorNotice
          error={failed[0].error}
          onRetry={() => failed.forEach(({ refetch }) => void refetch())}
          retrying={failed.some(({ isFetching }) => isFetching)}
        />
      )}
    </Page>
  );
}
