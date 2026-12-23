import { render, screen } from '@testing-library/react';
import { QueryClientProvider } from '@tanstack/react-query';
import userEvent from '@testing-library/user-event';
import { createQueryClient } from '../../queryClient';
import { fakeApi, OFFLINE } from '../../test/fakeApi';
import { DUMBBELL_ROW, EXERCISES, exercise, person, PULL_UP, RIDE } from '../../test/fixtures';
import { renderApp } from '../../test/renderApp';
import { ExercisePicker } from './ExercisePicker';

const MANY = Array.from({ length: 100 }, (_, at) => exercise(`squat-${at}`, `Squat ${at}`));
const LIST = [...EXERCISES, DUMBBELL_ROW, PULL_UP, RIDE];

describe('the exercise list', () => {
  const open = (exercises = LIST) => {
    const api = fakeApi({ 'GET /api/me': person(), 'GET /api/exercises': { exercises } });
    return { api, ...renderApp('/exercises') };
  };
  const names = () => screen.getAllByRole('listitem').map((row) => row.querySelector('a span span')?.textContent);

  it('searches and filters, and leads to each exercise', async () => {
    const { user } = open();
    expect(await screen.findByText('4 exercises')).toBeVisible();
    expect(screen.queryByText('Steady State Ride')).not.toBeInTheDocument();
    await user.type(screen.getByLabelText('Search'), 'bb bench');
    expect(names()).toEqual(['Barbell Bench Press']);
    expect(screen.getByRole('link', { name: /Barbell Bench Press/ })).toHaveAttribute('href', '/exercises/barbell-bench-press');
    await user.clear(screen.getByLabelText('Search'));
    await user.selectOptions(screen.getByLabelText('Muscle'), 'Back');
    expect(names()).toEqual(['Dumbbell Row', 'Pull-Up']);
    await user.selectOptions(screen.getByLabelText('Equipment'), 'Dumbbell');
    expect(names()).toEqual(['Dumbbell Row']);
  });

  it('says when nothing fits, and how to go on', async () => {
    const { user } = open();
    await user.type(await screen.findByLabelText('Search'), 'curling');
    await user.selectOptions(screen.getByLabelText('Muscle'), 'Chest');
    expect(screen.getByText('No exercise fits. Try another word or fewer filters.')).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Clear search and filters' }));
    expect(names()).toHaveLength(4);
    expect(screen.getByLabelText('Search')).toHaveValue('');
  });

  it('shows a long list in steps', async () => {
    const { user } = open(MANY);
    expect(await screen.findByText('100 exercises')).toBeVisible();
    expect(names()).toHaveLength(40);
    await user.click(screen.getByRole('button', { name: 'Show more' }));
    expect(names()).toHaveLength(80);
    await user.type(screen.getByLabelText('Search'), 'squat');
    expect(names()).toHaveLength(40);
  });

  it('can be asked for again without a connection', async () => {
    const { api, user } = open();
    api.set({ 'GET /api/exercises': OFFLINE });
    expect(await screen.findByRole('alert')).toHaveTextContent('No connection.');
    api.set({ 'GET /api/exercises': { exercises: LIST } });
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('4 exercises')).toBeVisible();
  });
});

describe('the exercise picker', () => {
  it('gives the picked exercise, and only those of the kind that is asked for', async () => {
    fakeApi({ 'GET /api/exercises': { exercises: LIST } });
    const onPick = vi.fn();
    const user = userEvent.setup();
    const client = createQueryClient();
    const picker = (kind?: 'hold') => (
      <QueryClientProvider client={client}>
        <ExercisePicker onPick={onPick} kind={kind} />
      </QueryClientProvider>
    );
    const { rerender } = render(picker());
    await user.click(await screen.findByRole('button', { name: /Pull-Up/ }));
    expect(onPick).toHaveBeenCalledWith(PULL_UP);
    rerender(picker('hold'));
    expect(screen.getByText('1 exercise')).toBeVisible();
    expect(screen.getByRole('button', { name: /Plank/ })).toBeVisible();
  });
});
