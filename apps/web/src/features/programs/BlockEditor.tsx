import { PROGRAM_LIMITS, TARGET_LIMITS, type ExerciseSummary, type TargetValues } from '@topgym/shared';
import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '../../components/Button';
import { Choice } from '../../components/Choice';
import { NumberField } from '../../components/NumberField';
import { Sheet } from '../../components/Sheet';
import { useFocusWrong } from '../../components/useFocusWrong';
import { gramsText, parseGrams } from '../../numbers';
import {
  canGetHeavier,
  formOf,
  readForm,
  takesWeight,
  type BlockErrors,
  type BlockForm,
} from './blockForm';
import styles from './BlockEditor.module.css';
import { duplicates, sharerOf, withBlock, type Draft, type DraftBlock, type DraftWorkout } from './draft';
import { ruleText } from './ruleText';
import { SharingNote } from './SharingNote';
import { weightTexts } from './weightTexts';

/** What was changed in the fields and is not in the draft yet. */
export interface BlockWork {
  typed: BlockForm;
  /** The last fields that made sense, for what is said about sharing while someone is typing. */
  settled: DraftBlock;
  /** The block on a shared target for which the typed weight and step hold instead of its own. */
  typedFor?: string;
  /** What was typed for the block itself, while the fields hold the weight and step of a target it joined. */
  own?: Pick<BlockForm, 'weight' | 'step'> & Pick<BlockWork, 'typedFor'>;
}

interface BlockEditorProps {
  draft: Draft;
  planned: DraftWorkout;
  /** One of the draft, or a new one that is not in it yet. */
  block: DraftBlock;
  exercise: ExerciseSummary;
  /** The targets that the saved program has for this exercise. */
  known: TargetValues[];
  /** None as long as nothing was changed. */
  work?: BlockWork;
  onChange: (work: BlockWork) => void;
  onClose: () => void;
  onDone: (block: DraftBlock) => void;
  onRemove: () => void;
}

type Mode = 'repsThenWeight' | 'everyTime' | 'repsOnly';
/** What each way of getting harder means for a target. */
const MODES: Record<Mode, Pick<BlockForm, 'rule' | 'repsOnly'>> = {
  repsThenWeight: { rule: 'reps_then_weight', repsOnly: false },
  everyTime: { rule: 'weight_every_time', repsOnly: false },
  repsOnly: { rule: 'reps_then_weight', repsOnly: true },
};

/** The target of one exercise in a planned workout, with its rule and rest. */
export function BlockEditor(props: BlockEditorProps) {
  const { draft, planned, block, exercise, known, work, onChange, onClose, onDone, onRemove } = props;
  const { t } = useTranslation();
  const { typed, settled, typedFor, own }: BlockWork = work ?? { typed: formOf(block, exercise), settled: block };
  const [errors, setErrors] = useState<BlockErrors>({});
  const [form, focusWrong] = useFocusWrong<HTMLFormElement>();

  const read = (form: BlockForm) => readForm(form, block, exercise, known);
  const isNew = !planned.blocks.some(({ key }) => key === block.key);
  const withThis = withBlock(draft, planned.key, settled);
  const sharer = sharerOf(withThis, settled);
  /** The fields as they are on screen: on a shared target its weight and step, unless others were typed for it. */
  const shownWith = (other: DraftBlock | undefined, form: BlockForm, holdsFor?: string) =>
    other && other.key !== holdsFor ? withTargetOf(other, form) : form;
  const shown = shownWith(sharer, typed, typedFor);
  const isTwice = duplicates(withThis).has(block.key);

  /** The other block on the target that these fields ask for; until they make sense, that of now. */
  const sharerWith = (next: BlockForm) => {
    const { block: asked } = read(next);
    return asked ? sharerOf(withBlock(draft, planned.key, asked), asked) : sharer;
  };
  type Change = Pick<BlockWork, 'typed' | 'typedFor' | 'own'>;
  const change = (next: Change) => {
    setErrors({});
    onChange({ ...next, settled: read(next.typed).block ?? settled });
  };
  /** Its own weight and step, to come back to; none on the target it was on from the start. */
  const setAside = (): BlockWork['own'] => {
    const isJoined = sharer && sharer.key !== typedFor && sharer.key !== sharerOf(draft, block)?.key;
    return isJoined ? { weight: typed.weight, step: typed.step, typedFor } : own;
  };
  const field = (name: keyof BlockErrors) => ({
    value: shown[name],
    error: errors[name],
    onChange: (text: string) => change({ typed: { ...typed, [name]: text }, typedFor, own }),
  });
  /** A field of the target itself: typing in it changes the shared one. */
  const targetField = (name: 'weight' | 'step') => ({
    ...field(name),
    onChange: (text: string) =>
      change({ typed: { ...shown, [name]: text }, typedFor: sharer?.key, own: sharer && setAside() }),
  });
  /** What choosing a way of getting harder makes of the fields. */
  const chosen = (mode: Mode): Change & { joined?: DraftBlock } => {
    const { typedFor: ownFor, ...numbers } = own ?? { typedFor };
    const next = { ...typed, ...numbers, ...MODES[mode] };
    const joined = sharerWith(next);
    // It stays on its target, and changes that for all of them.
    if (joined && joined.key === sharer?.key) {
      return { typed: { ...shown, ...MODES[mode] }, typedFor: joined.key, own: setAside(), joined };
    }
    // On another target its weight and step hold. Only whether there is a step at all was just chosen.
    if (joined && (joined.stepG === 0) !== MODES[mode].repsOnly) {
      return {
        typed: { ...withTargetOf(joined, next), ...MODES[mode] },
        typedFor: joined.key,
        own: { weight: next.weight, step: next.step, typedFor: ownFor },
        joined,
      };
    }
    return { typed: next, typedFor: ownFor, joined };
  };
  const choose = (mode: Mode) => {
    const { joined: _joined, ...next } = chosen(mode);
    change(next);
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const { block: asked, errors: wrong = {} } = read(shown);
    if (asked && !isTwice) return onDone(asked);
    setErrors(wrong);
    focusWrong();
  };

  const heavier = canGetHeavier(exercise);
  const isHold = block.values.kind === 'hold';
  const lineFor = (form: BlockForm, mode?: Mode) => {
    // While the numbers make no sense, the last ones that did.
    const last = { ...formOf(settled, exercise), ...(mode && MODES[mode]) };
    return ruleText(read(form).block ?? read(last).block ?? settled, exercise);
  };
  const option = (value: Mode, label: string) => {
    const next = chosen(value);
    return { value, label, text: lineFor(shownWith(next.joined, next.typed, next.typedFor), value) };
  };
  let mode: Mode = shown.rule === 'weight_every_time' ? 'everyTime' : 'repsThenWeight';
  if (shown.repsOnly) mode = 'repsOnly';
  const single = !isHold && shown.rule === 'weight_every_time';
  const repsLimits = { ...TARGET_LIMITS.repsHigh, step: 1 };

  return (
    <Sheet
      title={exercise.nameEn}
      onClose={onClose}
      dismissible={!work}
      footer={
        <>
          <Button onClick={onClose}>{t('common.cancel')}</Button>
          <Button variant="primary" type="submit" form={block.key}>
            {t('block.done')}
          </Button>
        </>
      }
    >
      <form ref={form} id={block.key} noValidate className={styles.form} onSubmit={submit}>
        <SharingNote
          draft={draft}
          planned={planned}
          block={block}
          changed={settled}
          isTwice={isTwice}
          exercise={exercise}
        />
        <div className={styles.fields}>
          <NumberField {...TARGET_LIMITS.sets} step={1} label={t('block.sets')} {...field('sets')} />
          <NumberField {...PROGRAM_LIMITS.restSeconds} step={15} label={t('block.rest')} {...field('rest')} />
          {isHold && <NumberField {...TARGET_LIMITS.seconds} step={5} label={t('block.seconds')} {...field('seconds')} />}
          {single && <NumberField {...repsLimits} label={t('block.reps')} {...field('low')} />}
          {!isHold && !single && <NumberField {...repsLimits} label={t('block.low')} {...field('low')} />}
          {!isHold && !single && <NumberField {...repsLimits} label={t('block.high')} {...field('high')} />}
          {takesWeight(exercise) && (
            <NumberField
              decimal
              min={0}
              max={TARGET_LIMITS.weightG.max / 1000}
              step={(parseGrams(shown.step) || exercise.defaultStepG) / 1000}
              {...weightTexts(t, exercise)}
              {...targetField('weight')}
            />
          )}
          {heavier && !shown.repsOnly && (
            <NumberField
              decimal
              min={0.5}
              max={PROGRAM_LIMITS.stepG.max / 1000}
              step={0.5}
              label={exercise.weightIsAssistance ? t('block.stepDown') : t('block.step')}
              {...targetField('step')}
            />
          )}
        </div>
        {heavier ? (
          <Choice
            label={t('block.harder')}
            value={mode}
            onChange={choose}
            options={[
              option('repsThenWeight', t('block.repsThenWeight')),
              option('everyTime', t('block.everyTime')),
              ...(exercise.takesAddedWeight ? [option('repsOnly', t('block.repsOnly'))] : []),
            ]}
          />
        ) : (
          <div>
            <p className={styles.legend}>{t('block.harder')}</p>
            <p className={styles.quiet}>{lineFor(shown)}</p>
          </div>
        )}
        {!isNew && (
          <Button variant="quiet" className={styles.remove} onClick={onRemove}>
            {t('block.remove', { day: planned.name })}
          </Button>
        )}
      </form>
    </Sheet>
  );
}

const withTargetOf = ({ stepG, values }: DraftBlock, form: BlockForm): BlockForm => ({
  ...form,
  weight: gramsText(values.weightG),
  step: stepG > 0 ? gramsText(stepG) : form.step,
  repsOnly: stepG === 0,
});
