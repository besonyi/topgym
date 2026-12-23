# TopGYM works online only

Date: 2026-12-23 · Status: accepted, changed the same day for sets that could not be saved

Gyms often have poor signal, so a reader would expect a workout app to work offline. We decided that TopGYM needs a connection to log anything. The owner chose this over full offline use and over a short-drop queue, because the group is small and storing workouts on the phone and syncing them later would complicate every part of the app.

## Considered options

- **Full workout offline:** start, log and finish without signal, then sync. Rejected as the most complex option.
- **Survive short drops:** queue sets on the phone and send them later. Rejected for the first version.

## Consequences

- The server holds the only copy of a workout. Each set is saved as it is logged.
- A set that fails to save stays on screen, clearly marked, with a retry.
- When `home` or its internet connection is down, nobody can log.
- Adding offline use later means redesigning how workouts are stored and saved, not adding a feature on top.

## Change on 2026-12-23: unsaved sets stay on the phone

At first, closing the app lost a set that was not saved yet. Phones close apps in the background without asking, and a lost set is the worst thing that can happen in a workout app. The owner decided that the phone keeps such a set until the server has it, and sends it when the app is opened again.

Only that: opening the app, starting and finishing a workout still need a connection. The sets are kept in the browser's storage, for one person at a time, and removed when they are saved, on signing out, and when someone else signs in. We accept one limit: if a set reached the server but its answer was lost, and the set is then changed or deleted on another phone, the first phone puts its own version back when it is opened.
