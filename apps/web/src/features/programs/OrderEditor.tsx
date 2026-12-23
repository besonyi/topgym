import type { ExerciseSummary } from '@topgym/shared';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { HandleIcon, MoreIcon, UpIcon } from '../../components/icons';
import { moveBlock, movePlannedWorkout, type Draft } from './draft';
import styles from './OrderEditor.module.css';
import { useDragOrder } from './useDragOrder';

interface OrderEditorProps {
  draft: Draft;
  exercises: Map<string, ExerciseSummary>;
  onChange: (draft: Draft) => void;
}

/** The planned workouts and their blocks, to put into another order. */
export function OrderEditor({ draft, exercises, onChange }: OrderEditorProps) {
  const { t } = useTranslation();
  const nameOf = (exerciseId: string) => exercises.get(exerciseId)?.nameEn ?? t('editor.unknownExercise');
  return (
    <>
      <p>{t('order.text')}</p>
      <Ordered
        entries={draft.plannedWorkouts.map(({ key, name, blocks }) => ({
          key,
          name,
          more: blocks.length > 0 && (
            <Ordered
              entries={blocks.map((block) => ({ key: block.key, name: nameOf(block.exerciseId) }))}
              onMove={(from, to) => onChange(moveBlock(draft, key, from, to))}
            />
          ),
        }))}
        heading
        onMove={(from, to) => onChange(movePlannedWorkout(draft, from, to))}
      />
    </>
  );
}

interface OrderedProps {
  entries: { key: string; name: string; more?: ReactNode }[];
  /** Whether the names are headings of what `more` holds. */
  heading?: boolean;
  onMove: (from: number, to: number) => void;
}

/** A list whose entries move with buttons, which do everything, or by dragging their handle. */
function Ordered({ entries, heading = false, onMove }: OrderedProps) {
  const { t } = useTranslation();
  const { list, handle, styleOf, dragged } = useDragOrder(onMove);
  const [moved, setMoved] = useState<{ name: string; place: number }>();
  /** The button that moved an entry: moving it in the page takes the focus away. */
  const used = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    used.current?.focus();
    // Once only: the next change may come from another list.
    used.current = null;
  }, [entries]);

  const move = (button: HTMLButtonElement, from: number, to: number) => {
    if (to < 0 || to >= entries.length) return;
    used.current = button;
    onMove(from, to);
    setMoved({ name: entries[from].name, place: to + 1 });
  };

  return (
    <>
      <ul ref={list} className={`${heading ? styles.workouts : styles.blocks} ${dragged === undefined ? '' : styles.dragging}`}>
        {entries.map(({ key, name, more }, index) => (
          <li key={key} style={styleOf(index)} className={index === dragged ? styles.dragged : undefined}>
            <div className={styles.entry}>
              <span className={styles.handle} aria-hidden="true" {...handle(index)}>
                <HandleIcon />
              </span>
              {heading ? <h2 className={styles.name}>{name}</h2> : <span className={styles.name}>{name}</span>}
              <button
                type="button"
                aria-label={t('order.up', { name })}
                aria-disabled={index === 0}
                onClick={(event) => move(event.currentTarget, index, index - 1)}
              >
                <UpIcon />
              </button>
              <button
                type="button"
                aria-label={t('order.down', { name })}
                aria-disabled={index === entries.length - 1}
                onClick={(event) => move(event.currentTarget, index, index + 1)}
              >
                <MoreIcon />
              </button>
            </div>
            {more}
          </li>
        ))}
      </ul>
      {moved && (
        <p role="status" className="visually-hidden">
          {t('order.moved', { ...moved, count: entries.length })}
        </p>
      )}
    </>
  );
}
