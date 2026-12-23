import { act, fireEvent, render, screen } from '@testing-library/react';
import { UnsavedWorkProvider } from '../../unsavedWork';
import { remainingSeconds, useRest } from './restTimer';
import { RestProvider } from './RestProvider';
import { RestTimer } from './RestTimer';

const rings = vi.fn();
class FakeAudio {
  state = 'running';
  currentTime = 0;
  destination = {};
  resume = async () => {};
  createOscillator = () => ({ frequency: {}, connect: (next: unknown) => next, start: rings, stop: () => {} });
  createGain = () => ({ gain: { setValueAtTime() {}, linearRampToValueAtTime() {} }, connect: (next: unknown) => next });
}

function Harness() {
  const { rest, start, add, stop, wakeBell } = useRest();
  return (
    <div onClick={wakeBell}>
      <button onClick={() => start('workout-1', 90)}>Start</button>
      {rest && <RestTimer rest={rest} onAdd={add} onStop={stop} />}
    </div>
  );
}
const app = (shown: boolean) => (
  <UnsavedWorkProvider>{shown && <RestProvider><Harness /></RestProvider>}</UnsavedWorkProvider>
);
let visibility: DocumentVisibilityState;
const show = (state: DocumentVisibilityState) =>
  act(() => {
    visibility = state;
    document.dispatchEvent(new Event('visibilitychange'));
  });
const pass = (seconds: number) => act(() => vi.advanceTimersByTime(seconds * 1000));
/** The phone is locked: the clock goes on, but nothing runs. */
const sleep = (seconds: number) => vi.setSystemTime(Date.now() + seconds * 1000);
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

beforeEach(() => {
  vi.useFakeTimers();
  rings.mockClear();
  visibility = 'visible';
  vi.stubGlobal('AudioContext', FakeAudio);
  vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('remainingSeconds', () => {
  it('goes by the clock and never below zero', () => {
    expect(remainingSeconds(90_000, 0)).toBe(90);
    expect(remainingSeconds(90_000, 60_000)).toBe(30);
    expect(remainingSeconds(90_000, 60_400)).toBe(30);
    expect(remainingSeconds(90_000, 200_000)).toBe(0);
  });
});

describe('the rest timer', () => {
  it('has 30 s left after the phone was locked for 60 of 90', () => {
    render(app(true));
    click('Start');
    expect(screen.getByRole('timer')).toHaveTextContent('1:30');
    show('hidden');
    sleep(60);
    show('visible');
    pass(0.3);
    expect(screen.getByRole('timer')).toHaveTextContent('0:30');
  });

  it('starts anew when the next set is logged early', () => {
    render(app(true));
    click('Start');
    pass(60);
    click('Start');
    expect(screen.getByRole('timer')).toHaveTextContent('1:30');
    pass(45);
    expect(rings).not.toHaveBeenCalled();
  });

  it('rings once at the end and says so', () => {
    render(app(true));
    click('Start');
    pass(89);
    expect(screen.queryByText('Rest is over')).not.toBeInTheDocument();
    pass(2);
    expect(screen.getByText('Rest is over')).toBeVisible();
    const once = rings.mock.calls.length;
    expect(once).toBeGreaterThan(0);
    pass(60);
    expect(rings).toHaveBeenCalledTimes(once);
  });

  it('makes no sound while the page is hidden, nor late after unlocking', () => {
    render(app(true));
    click('Start');
    show('hidden');
    sleep(95);
    show('visible');
    pass(5);
    expect(screen.getByText('Rest is over')).toBeVisible();
    click('Start');
    show('hidden');
    pass(91);
    show('visible');
    pass(5);
    expect(rings).not.toHaveBeenCalled();
  });

  it('goes on while its screen is away, and does not ring again when that is back', () => {
    const { rerender } = render(app(true));
    click('Start');
    rerender(app(false));
    pass(60);
    rerender(app(true));
    expect(screen.getByRole('timer')).toHaveTextContent('0:30');
    click('Start');
    pass(91);
    rings.mockClear();
    rerender(app(false));
    rerender(app(true));
    pass(5);
    expect(screen.getByText('Rest is over')).toBeVisible();
    expect(rings).not.toHaveBeenCalled();
  });

  it('gets longer, shorter or skipped', () => {
    render(app(true));
    click('Start');
    click('15 seconds more');
    expect(screen.getByRole('timer')).toHaveTextContent('1:45');
    click('15 seconds less');
    click('15 seconds less');
    expect(screen.getByRole('timer')).toHaveTextContent('1:15');
    click('Skip rest');
    expect(screen.queryByRole('timer')).not.toBeInTheDocument();
    pass(120);
    expect(rings).not.toHaveBeenCalled();
  });
});
