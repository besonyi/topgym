import { useMutation } from '@tanstack/react-query';
import { api, hasCode } from '../../api';
import type { ExerciseSummary, ProgramView } from '@topgym/shared';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import { Button } from '../../components/Button';
import { Field } from '../../components/Field';
import { ErrorNotice, Notice } from '../../components/Notice';
import { NumberField } from '../../components/NumberField';
import { Page } from '../../components/Page';
import { Sheet } from '../../components/Sheet';
import { useFocusWrong } from '../../components/useFocusWrong';
import { useLeaveGuard } from '../../components/useLeaveGuard';
import { numberText, parseNumber } from '../../numbers';
import { ExercisePicker } from '../exercises/ExercisePicker';
import { BlockEditor } from './BlockEditor';
import { copyName, firstDayName, nextDayName } from './dayNames';
import {
  addPlannedWorkout,
  contentsOf,
  copyPlannedWorkout,
  draftOf,
  duplicates,
  isChanged,
  newBlock,
  newDraft,
  putBlock,
  removeBlock,
  removePlannedWorkout,
  renamePlannedWorkout,
  type Draft,
  type DraftBlock,
  type DraftWorkout,
} from './draft';
import { cleanName, nameProblem } from './names';
import { OrderEditor } from './OrderEditor';
import { PlannedWorkoutSection } from './PlannedWorkoutSection';
import { PlannedWorkoutSheet } from './PlannedWorkoutSheet';
import styles from './ProgramEditor.module.css';
import { useSaveProgram, type DraftOrigin } from './useSaveProgram';

const WEEKS = { min: 1, max: 52 };
const MAX_PLANNED_WORKOUTS = 14;

interface ProgramEditorProps {
  origin: DraftOrigin;
  /** The program as it was loaded; none for a new one. */
  program?: ProgramView;
  exercises: Map<string, ExerciseSummary>;
  /** Gets the program as it is now, when the person gives up their changes for it. */
  onReloaded?: (program: ProgramView) => void;
}

/** What is open above the program. */
type Open =
  | { type: 'pick'; planned: DraftWorkout }
  | { type: 'block'; planned: DraftWorkout; block: DraftBlock }
  | { type: 'planned'; planned: DraftWorkout };

/** A new or saved program with everything in it. Nothing is sent before it is saved as a whole. */
export function ProgramEditor({ origin, program, exercises, onReloaded }: ProgramEditorProps) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [before] = useState<Draft>(() => (program ? draftOf(program) : newDraft(firstDayName())));
  const [draft, setDraft] = useState(before);
  const [weeks, setWeeks] = useState(numberText(before.weeks));
  const [open, setOpen] = useState<Open | null>(null);
  /** Whether the open sheet holds a change that is not in the draft yet. */
  const [sheetChanged, setSheetChanged] = useState(false);
  const [ordering, setOrdering] = useState(false);
  /** Whether saving was tried: what is wrong is marked from then on. */
  const [tried, setTried] = useState(false);
  const [content, focusWrong] = useFocusWrong<HTMLDivElement>();
  const save = useSaveProgram(origin);
  const reload = useMutation({
    mutationFn: () => api<ProgramView>('GET', `/api/programs/${origin.id}`),
    onSuccess: onReloaded,
  });
  const { question, leave } = useLeaveGuard(
    isChanged(draft, before) || weeks !== numberText(before.weeks) || sheetChanged,
  );

  const close = () => {
    setOpen(null);
    setSheetChanged(false);
  };
  const apply = (changed: Draft) => {
    setDraft(changed);
    close();
  };

  const weekCount = parseNumber(weeks) ?? NaN;
  const weeksFit = Number.isInteger(weekCount) && weekCount >= WEEKS.min && weekCount <= WEEKS.max;
  const twice = duplicates(draft);
  const wrongName = nameProblem(draft.name);
  const fits =
    !wrongName && weeksFit && twice.size === 0 && draft.plannedWorkouts.every(({ blocks }) => blocks.length > 0);
  const hasOrder = draft.plannedWorkouts.length > 1 || draft.plannedWorkouts[0].blocks.length > 1;
  const finishes = weeksFit && program !== undefined && program.status !== 'finished' && weekCount < program.week;

  const send = () => {
    reload.reset();
    if (!fits) {
      save.reset();
      setTried(true);
      focusWrong();
      return;
    }
    save.mutate(contentsOf({ ...draft, weeks: weekCount }), {
      // Not when the person left meanwhile.
      onSuccess: ({ id }) =>
        leave(() => void navigate('/programs', { replace: true, state: { saved: { id, isNew: !program } } })),
    });
  };
  const loadCurrent = () => {
    if (program) reload.mutate();
    // Its first saving got through: from now on it is a program like any other.
    else leave(() => void navigate(`/programs/${origin.id}`, { replace: true }));
  };

  const title = program ? t('editor.editTitle') : t('editor.newTitle');
  if (ordering) {
    return (
      <Page
        key="order"
        title={t('order.open')}
        floor={
          <Button variant="primary" onClick={() => setOrdering(false)}>
            {t('order.done')}
          </Button>
        }
      >
        <OrderEditor draft={draft} exercises={exercises} onChange={setDraft} />
        {question}
      </Page>
    );
  }

  /** Saving again would only be refused again. */
  const isOutdated = hasCode(save.error, 'program_changed');
  const floor = (
    <>
      {tried && !fits && <Notice tone="problem">{t('editor.fixFirst')}</Notice>}
      {reload.isError && <ErrorNotice error={reload.error} />}
      {isOutdated ? (
        <Notice
          tone="problem"
          action={{ label: t('editor.load'), onClick: loadCurrent, busy: reload.isPending }}
        >
          {t('editor.changed')}
        </Notice>
      ) : (
        save.isError && <ErrorNotice error={save.error} texts={{ network: 'editor.lost', not_found: 'editor.gone' }} />
      )}
      {!isOutdated && (
        <Button variant="primary" busy={save.isPending} onClick={send}>
          {t('editor.save')}
        </Button>
      )}
    </>
  );

  return (
    <Page key="edit" title={title} back="/programs" floor={floor}>
      {/* What is being saved stays as it is until there is an answer. */}
      <div ref={content} className={styles.content} inert={save.isPending}>
        <Field
          label={t('editor.name')}
          value={draft.name}
          autoCapitalize="sentences"
          autoComplete="off"
          enterKeyHint="done"
          error={tried ? wrongName : undefined}
          onChange={(event) => setDraft({ ...draft, name: cleanName(event.target.value) })}
        />
        <NumberField
          {...WEEKS}
          label={t('editor.weeks')}
          step={1}
          value={weeks}
          onChange={setWeeks}
          hint={finishes ? t('editor.weeksFinish', { week: program.week }) : undefined}
          error={tried && !weeksFit ? t('editor.wholeNumber', WEEKS) : undefined}
        />
        {draft.plannedWorkouts.map((planned) => (
          <PlannedWorkoutSection
            key={planned.key}
            draft={draft}
            planned={planned}
            exercises={exercises}
            twice={twice}
            tried={tried}
            onChange={() => setOpen({ type: 'planned', planned })}
            onAdd={() => setOpen({ type: 'pick', planned })}
            onOpen={(block) => setOpen({ type: 'block', planned, block })}
          />
        ))}
        <div className={styles.more}>
          {draft.plannedWorkouts.length < MAX_PLANNED_WORKOUTS ? (
            <Button onClick={() => setDraft(addPlannedWorkout(draft, nextDayName(draft)))}>{t('editor.addDay')}</Button>
          ) : (
            <p className={styles.note}>{t('editor.fullProgram', { max: MAX_PLANNED_WORKOUTS })}</p>
          )}
          {hasOrder && <Button onClick={() => setOrdering(true)}>{t('order.open')}</Button>}
        </div>
      </div>

      {open?.type === 'pick' && (
        <Sheet title={t('editor.addExerciseLabel', { name: open.planned.name })} onClose={close} tall>
          <ExercisePicker
            onPick={(exercise) =>
              setOpen({ type: 'block', planned: open.planned, block: newBlock(draft, exercise) })
            }
          />
        </Sheet>
      )}
      {open?.type === 'block' && (
        <BlockEditor
          draft={draft}
          planned={open.planned}
          block={open.block}
          exercise={exercises.get(open.block.exerciseId)!}
          onChanged={() => setSheetChanged(true)}
          onClose={close}
          onDone={(block) => apply(putBlock(draft, open.planned.key, block))}
          onRemove={() => apply(removeBlock(draft, open.block.key))}
        />
      )}
      {open?.type === 'planned' && (
        <PlannedWorkoutSheet
          planned={open.planned}
          isOnly={draft.plannedWorkouts.length === 1}
          isFull={draft.plannedWorkouts.length >= MAX_PLANNED_WORKOUTS}
          onChanged={() => setSheetChanged(true)}
          onClose={close}
          onRename={(name) => apply(renamePlannedWorkout(draft, open.planned.key, name))}
          onCopy={(name) => {
            const renamed = renamePlannedWorkout(draft, open.planned.key, name);
            apply(copyPlannedWorkout(renamed, open.planned.key, copyName(renamed, name)));
          }}
          onRemove={() => apply(removePlannedWorkout(draft, open.planned.key))}
        />
      )}
      {question}
    </Page>
  );
}
