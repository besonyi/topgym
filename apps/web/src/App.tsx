import { QueryClientProvider, type QueryClient } from '@tanstack/react-query';
import { Outlet, ScrollRestoration, type createBrowserRouter, type RouteObject } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import styles from './App.module.css';
import { TabBar } from './components/TabBar';
import { People } from './features/admin/People';
import { TemporaryPasswordProvider } from './features/admin/TemporaryPassword';
import { Gate } from './features/auth/Gate';
import { ExerciseArea } from './features/exercises/ExerciseArea';
import { ExerciseList } from './features/exercises/ExerciseList';
import { ExerciseScreen } from './features/exercises/ExerciseScreen';
import { PastWorkout } from './features/history/PastWorkout';
import { WorkoutHistory } from './features/history/WorkoutHistory';
import { Home } from './features/home/Home';
import { ProgramList } from './features/programs/ProgramList';
import { ProgramScreen } from './features/programs/ProgramScreen';
import { ChangePassword } from './features/settings/ChangePassword';
import { Settings } from './features/settings/Settings';
import { ClosingGuard } from './features/workout/ClosingGuard';
import { PersonSetsProvider } from './features/workout/PersonSetsProvider';
import { RestProvider } from './features/workout/RestProvider';
import { WorkoutScreen } from './features/workout/WorkoutScreen';
import { Crashed, NotFound } from './features/Problems';
import { UnsavedWorkProvider } from './unsavedWork';

/** Every screen, whether or not it has the tab bar. */
function Shell() {
  return (
    <div className={styles.shell}>
      <Outlet />
      <ScrollRestoration />
    </div>
  );
}

function WithTabs() {
  return (
    <div className={`${styles.shell} ${styles.withTabs}`}>
      <Outlet />
      <TabBar />
    </div>
  );
}

/** Unsaved sets and the rest between two sets go on while someone looks at another screen. */
function Training() {
  return (
    <PersonSetsProvider>
      <RestProvider>
        <Outlet />
      </RestProvider>
    </PersonSetsProvider>
  );
}

export const routes: RouteObject[] = [
  {
    element: <Shell />,
    errorElement: <Crashed />,
    children: [
      {
        element: <Gate />,
        children: [
          {
            element: <Training />,
            children: [
              {
                element: <WithTabs />,
                children: [
                  { path: '/', element: <Home /> },
                  { path: '/programs', element: <ProgramList /> },
                  // Also /programs/new, the editor with a new program.
                  { path: '/programs/:id', element: <ProgramScreen /> },
                  {
                    path: '/exercises',
                    element: <ExerciseArea />,
                    children: [
                      { index: true, element: <ExerciseList /> },
                      { path: ':id', element: <ExerciseScreen /> },
                    ],
                  },
                  { path: '/history', element: <WorkoutHistory /> },
                  { path: '/history/:id', element: <PastWorkout /> },
                  { path: '/settings', element: <Settings /> },
                  { path: '/settings/password', element: <ChangePassword /> },
                  { path: '/people', element: <People /> },
                  { path: '*', element: <NotFound /> },
                ],
              },
              { path: '/workout', element: <WorkoutScreen /> },
              // One with unsaved sets, whether or not it is still in progress.
              { path: '/workout/:id', element: <WorkoutScreen /> },
            ],
          },
        ],
      },
    ],
  },
];

interface AppProps {
  client: QueryClient;
  router: ReturnType<typeof createBrowserRouter>;
}

export function App({ client, router }: AppProps) {
  return (
    <QueryClientProvider client={client}>
      <TemporaryPasswordProvider>
        <UnsavedWorkProvider>
          <ClosingGuard />
          <RouterProvider router={router} />
        </UnsavedWorkProvider>
      </TemporaryPasswordProvider>
    </QueryClientProvider>
  );
}
