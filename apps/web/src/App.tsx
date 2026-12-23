import { QueryClientProvider, type QueryClient } from '@tanstack/react-query';
import { Outlet, ScrollRestoration, type createBrowserRouter, type RouteObject } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import styles from './App.module.css';
import { TabBar } from './components/TabBar';
import { People } from './features/admin/People';
import { TemporaryPasswordProvider } from './features/admin/TemporaryPassword';
import { Gate } from './features/auth/Gate';
import { ExerciseScreen } from './features/exercises/ExerciseScreen';
import { ExercisesScreen } from './features/exercises/ExercisesScreen';
import { PastWorkout } from './features/history/PastWorkout';
import { Home } from './features/home/Home';
import { ProgramScreen } from './features/programs/ProgramScreen';
import { ProgramsScreen } from './features/programs/ProgramsScreen';
import { ChangePassword } from './features/settings/ChangePassword';
import { Settings } from './features/settings/Settings';
import { WorkoutScreen } from './features/workout/WorkoutScreen';
import { Crashed, NotFound } from './features/Problems';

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

export const routes: RouteObject[] = [
  {
    element: <Shell />,
    errorElement: <Crashed />,
    children: [
      {
        element: <Gate />,
        children: [
          {
            element: <WithTabs />,
            children: [
              { path: '/', element: <Home /> },
              { path: '/programs', element: <ProgramsScreen /> },
              // Also /programs/new, the editor with a new program.
              { path: '/programs/:id', element: <ProgramScreen /> },
              { path: '/exercises', element: <ExercisesScreen /> },
              { path: '/exercises/:id', element: <ExerciseScreen /> },
              { path: '/history/:id', element: <PastWorkout /> },
              { path: '/settings', element: <Settings /> },
              { path: '/settings/password', element: <ChangePassword /> },
              { path: '/people', element: <People /> },
              { path: '*', element: <NotFound /> },
            ],
          },
          { path: '/workout', element: <WorkoutScreen /> },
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
        <RouterProvider router={router} />
      </TemporaryPasswordProvider>
    </QueryClientProvider>
  );
}
