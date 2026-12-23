# TopGYM works online only

Date: 2026-12-23 · Status: accepted

Gyms often have poor signal, so a reader would expect a workout app to work offline. We decided that TopGYM needs a connection to log anything. The owner chose this over full offline use and over a short-drop queue, because the group is small and storing workouts on the phone and syncing them later would complicate every part of the app.

## Considered options

- **Full workout offline:** start, log and finish without signal, then sync. Rejected as the most complex option.
- **Survive short drops:** queue sets on the phone and send them later. Rejected for the first version.

## Consequences

- The server holds the only copy of a workout. Each set is saved as it is logged.
- A set that fails to save stays on screen, clearly marked, with a retry. Closing the app at that moment loses it.
- When `home` or its internet connection is down, nobody can log.
- Adding offline use later means redesigning how workouts are stored and saved, not adding a feature on top.
