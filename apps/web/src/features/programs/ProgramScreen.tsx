import { useQuery } from '@tanstack/react-query';
import type { ProgramView } from '@topgym/shared';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useParams } from 'react-router';
import { queries } from '../../api';
import { Loading } from '../../components/Loading';
import { ErrorNotice } from '../../components/Notice';
import { Page } from '../../components/Page';
import { useUnsavedWork } from '../../unsavedWork';
import { useExercisesById } from '../exercises/useExercisesById';
import { ProgramEditor, type UnsavedProgram } from './ProgramEditor';
import type { DraftOrigin } from './useSaveProgram';

/** `/programs/new` and `/programs/:id`: the editor, once there is what it needs. */
export function ProgramScreen() {
  const { id } = useParams();
  return id === 'new' ? <NewProgram key="new" /> : <SavedProgram key={id} id={id!} />;
}

function NewProgram() {
  const { t } = useTranslation();
  const exercises = useExercisesById();
  const [left, keep] = useUnsavedWork<UnsavedProgram>('program/new');
  // The id is made once for this draft, so that saving it again cannot create a second program.
  const [origin] = useState<DraftOrigin>(() => left?.origin ?? { id: crypto.randomUUID() });
  if (!exercises.data) return <NotYet title={t('editor.newTitle')} waitingFor={[exercises]} />;
  return <ProgramEditor origin={origin} left={left} onUnsaved={keep} exercises={exercises.data} />;
}

function SavedProgram({ id }: { id: string }) {
  const { t } = useTranslation();
  const exercises = useExercisesById();
  const program = useQuery({ ...queries.program(id), staleTime: 0 });
  const [left, keep] = useUnsavedWork<UnsavedProgram>(`program/${id}`);
  /** What is being edited. Later answers do not touch it: that would drop the changes. */
  const [opened, setOpened] = useState(left?.program);
  // Not what an earlier visit left in the cache: it could only be refused when it is saved.
  if (!opened && program.isSuccess && program.isFetchedAfterMount && !program.isFetching) setOpened(program.data);

  if (!opened || !exercises.data) {
    return <NotYet title={t('editor.editTitle')} waitingFor={opened ? [exercises] : [program, exercises]} />;
  }
  return (
    <ProgramEditor
      key={opened.version}
      origin={opened}
      program={opened}
      left={opened === left?.program ? left : undefined}
      onUnsaved={keep}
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
