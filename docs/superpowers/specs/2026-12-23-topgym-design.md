# TopGYM: workout web app, design

Date: 2026-12-23 · Status: approved by the owner, 2026-12-23

Terms in this document are defined in [`GLOSSARY.md`](../../../GLOSSARY.md). Items marked **(proposed)** were not discussed with the owner and are listed again in §13; the owner approved them with the spec.

Rules marked **(added)** were settled while phase 1 was built, where this design left a question open. The owner has not approved them one by one.

## 1. Intent

A phone-first web app that the owner and a few friends use to plan, do and review their training. The owner wants his own app rather than Hevy or Strong. It is not a business.

**Success:** the owner logs every workout in TopGYM for two weeks without falling back on another app or notes. The two weeks start once phase 2 is live, because only then are all his training types covered.

## 2. Goals

1. Log weights, bodyweight, cardio and circuits, mixed freely in one workout.
2. Follow several multi-week programs at once, with targets that adjust to results.
3. Show what to do next, last time's numbers and a rest timer during a workout.
4. Show progress: exercise history, records, a training calendar and weekly sets per muscle.
5. Show our own 3D loop for each of the 711 exercises, added in batches.
6. English and Romanian, in kg and km.

## 3. Not in the first version

- Offline use ([ADR 0001](../../adr/0001-online-only.md))
- Custom exercises
- Sharing, a feed or any view of another person's training
- AI-generated workouts
- Native or app store versions
- Public sign-up, billing, or trainer and gym roles
- Percentage-of-max targets, supersets as their own feature, and pounds or miles
- Alerts while the phone is locked

## 4. Using the app

### 4.1 Screens

- **Home:** the next planned workout from each active program, a button for a one-off workout, and the workout in progress if there is one. The program of that workout is left out until it is finished. Past workouts are reached from here, and are corrected there **(added)**.
- **Workout:** the logging screen (§4.2).
- **Programs:** your programs, the starter programs and the editor.
- **Exercises:** search by name in either language, with filters for muscle and equipment. Each exercise shows its loop, muscles, equipment and your history.
- **Progress:** §7. It gets its own tab with phase 3; until then there are four tabs **(added)**.
- **Settings:** language, password, sign out and credits.

### 4.2 During a workout

- The current set fills the screen: exercise, target, last time's result and large controls for one-handed use. Values start at the target, so a set done as planned takes one tap.
- Logging a set starts the rest timer. Rest is set per exercise in the program; the default is 90 seconds **(proposed)**.
- The screen stays awake during a workout. Timers are calculated from the clock time, so they are still right after the phone was locked. A sound plays only while the app is open on screen.
- You can add, remove and reorder sets and blocks. A swap changes only today's workout, with an option to make it permanent. Phase 1 has no way on screen yet to reorder single sets; their order is stored, so it can be added **(added)**.
- **Swapping (added):**
  - An exercise with logged sets can't be swapped, because they would count for the new one. You add another exercise instead.
  - Swapping back to the first exercise brings its target back.
  - A permanent swap keeps the sets and reps. If the program already has that exercise with the same sets, reps and rule, it joins that target with its weight. Otherwise it gets a new target without a weight. It is refused if the program was changed in that place meanwhile, or if the target would then be twice in one planned workout.
- A set of a weighted exercise always has a weight, which can be 0 **(added)**.
- Sets can be marked as warm-up sets **(proposed)**.
- Each person has at most one workout in progress. It is stored on the server, so reloading or changing phone continues it.
- Finishing shows a summary with new records and what each target changes to next time.

### 4.3 Saving

Each set is sent as it is logged. If that fails, the set stays on screen marked as not saved, with a retry. Every set carries an ID made on the phone, so a retry can never save it twice. Unsaved sets are kept on the phone until they are saved, also when the app is closed, and are sent when it is opened again. Signing out, or signing in as someone else, removes them from the phone. Unsaved changes to a program survive signing in again as the same person, but not closing the app ([ADR 0001](../../adr/0001-online-only.md)). A set for an exercise that was swapped on another phone stays unsaved on screen until you decide what to do with it **(added)**. A circuit's clock runs on the phone and needs a connection only to save the score.

### 4.4 Look

Dark, with very large numbers and one strong accent colour. The 3D figure is plain and matte, with the working muscles lit in the accent colour. The app has the background of the loops, `#08090A`, and their accent, `#FF5A1F`, so that they blend in **(added)**. Text and controls meet WCAG AA contrast, and loops pause for people who have reduced motion turned on.

## 5. Programs

- A program has a number of weeks and an ordered list of planned workouts. The list repeats each week.
- A planned workout has no date. The next one is always the first not yet done, so nothing is lost by missing a day.
- You can skip a planned workout on purpose, which moves the program on without changing any target **(proposed)**. Tapping twice skips one **(added)**.
- Reordering planned workouts keeps the next one, even if others are moved ahead of it. Setting fewer weeks than the current one finishes the program **(added)**.
- Starting a starter program makes your own copy, which you can edit.
- Edits to an active program apply from the next workout. Past workouts never change.
- An edit is refused if the program changed since it was opened, such as by a finished workout. Otherwise it would undo what the workout did to the targets **(added)**.
- Finishing a workout moves its program on only if the program is still where it was at the start **(added)**.
- When the last week is done, the program is finished. You can restart it from your current targets **(proposed)**.

**Starter programs:** full body (3 days), push/pull/legs, bodyweight at home, and conditioning. The owner reviews their content before release.

## 6. Targets and progression rules

### 6.1 Which results count

- Targets belong to a program. Two programs with the same exercise never affect each other.
- Inside one program, an exercise that appears in several planned workouts with the same sets, reps and rule shares one target. If any of those differ, the targets are separate **(proposed)**.
- **Who keeps a shared target (added):**
  - A block keeps its target as long as its exercise, sets, reps and rule stay the same. Two targets that become equal by the rules stay two.
  - A new or changed block joins a target that matches, and takes over its weight. If the weight of a shared target is changed by hand, the changed one wins.
  - One planned workout can't have the same target twice.
  - If a workout still has two blocks with one target, such as after an edit, only the first with working sets counts.
- One-off workouts, warm-up sets, skipped blocks and swapped exercises never change a target.
- Doing some but not all of the planned sets is a miss.
- The first time, a target may have no weight. You enter one, and the rules work from it.
- You can change any target by hand at any time. That resets its miss count. A change by hand always wins: if you make one during a workout, its result no longer changes that target **(added)**.

### 6.2 Sets

| Rule | Hit | Hold | Miss |
|---|---|---|---|
| **Reps first, then weight** (e.g. 3 × 8–12) | Every set reaches the top of the range: add one weight step and return to the bottom | Every set is in the range | Any set is below the range |
| **Weight every time** (e.g. 5 × 5) | Every set reaches the reps: add one weight step | – | Any set is short |

- **Different weight used:** going heavier counts, and the next target builds on the lowest weight used across the planned sets. Going lighter is a miss **(proposed)**.
- **Weight step:** set per exercise in the program. Defaults **(proposed)**: 2.5 kg, or 1 kg per dumbbell.
- **What weight means:** the total including the bar, or the weight of one dumbbell or kettlebell when using a pair.
- **Assisted machines:** the weight is assistance, so getting harder means less of it.
- **Bodyweight:** reps first. At the top of the range, add weight if the exercise allows it. Otherwise the range moves up by one rep.
- **Reps only (added):** a choice for bodyweight exercises instead of a weight step. A hit moves the range up by one rep, and added weight stays as it is. Choosing a weight step for one block of a shared target sets it for all of them.
- **Limits (added):** the limits on what you can type don't stop the rules, which may go past them.
- **Timed holds:** add 5 seconds after a hit **(proposed)**. They have no choice of rule: a hit adds time, never weight **(added)**.

### 6.3 Cardio

Each cardio exercise in a program improves one focus after a hit. The other values stay the same.

| Focus | Default step (proposed) | Hit means |
|---|---|---|
| Distance | +0.5 km | Distance covered at the target pace or faster |
| Time | +2 min | Full time completed at the target pace, if one is set |
| Pace | 5 s per km faster | Full distance completed at the target pace or faster |

### 6.4 Circuits

| Format | Score | Hit means | What can get harder |
|---|---|---|---|
| Intervals | Rounds completed | All rounds completed | More rounds, longer work, shorter rest |
| AMRAP | Rounds plus extra reps | Target score reached | Higher score, longer time |
| EMOM | Minutes completed | All minutes completed | More minutes, more reps |
| For time | Time taken | Finished within the target time | Faster time, more rounds |

You pick one change per circuit. Default steps **(proposed)**: one round, one minute, one rep, or 5 seconds of work or rest. For time targets get 2% faster. You can set a limit, and the target stops there.

### 6.5 Misses and drops

- A miss repeats the same target. A hit, a hold or a drop resets the miss count.
- After three misses in a row, **weight drops by 10%**, rounded down to a weight step. With "Reps only" it is rounded down to 0.5 kg **(added)**.
- Added weight on a bodyweight exercise or a hold can drop to none. A weighted exercise keeps at least one step **(added)**.
- For an assisted machine, the help goes up by 10%, rounded up to a step **(added)**.
- A target that can't get easier is not a drop, and its misses go on counting **(added)**.
- For everything else **(proposed)**: reps, holds, cardio distance and cardio time drop by 10%, pace eases by 5%, and a circuit goes back one step.

### 6.6 Corrections

You can correct any past workout. Records and charts always follow. A target is recalculated only if the correction is to the latest result that affected it.

**(added)**

- You can change, add and delete the sets of a finished workout, but not its exercises.
- Workouts without a result for a target don't count as later ones, so the one before them can still be corrected. Adding sets to one of them can give it a result.
- A target changed by hand since the workout stays as it is, unless it was changed back.
- A corrected target also reaches the workout in progress, and later workouts without a result, unless theirs was a different one. Sets already logged in the workout in progress are then judged by the corrected target, so a correction upwards can turn them into a miss.
- The summary of a corrected workout says what happened to the target then, not what the target is now.

## 7. Progress

- **Exercise history:** every result for an exercise, with a trend line.
- **Records:** heaviest weight, most reps at a given weight, longest hold, farthest distance, longest time, and fastest pace over at least 1 km. Circuit scores are compared only between circuits with identical settings.
- **Calendar:** the days you trained, and which workout.
- **Weekly sets per muscle:** each set counts as 1 for primary muscles and 0.5 for secondary ones. Cardio, circuits and warm-up sets are left out **(proposed)**.

## 8. Exercises and loops

### 8.1 Exercise data

- Imported from a pinned release of [MoveKit's dataset](https://github.com/movekit-dev/exercise-database), licensed CC BY 4.0. The settings screen carries the credit.
- We add what it lacks: how each exercise is measured, whether it takes added weight, whether its weight is assistance, and a Romanian name. Claude drafts the names, and the owner corrects them.
- The dataset has no free how-to text, so there are no written instructions in the first version.
- An exercise is never removed from the data, and one that has a target or a set is never measured in another way: the API doesn't start with such data **(added)**.
- Exercises measured by distance and time are not offered before phase 2 **(added)**.

### 8.2 Loops

See [ADR 0002](../../adr/0002-own-3d-loops.md) for the reasoning and the limits on MoveKit's media.

- One figure and a shared set of equipment models are drawn live with three.js. Each exercise adds a small pose file with its key positions, contact points, equipment and camera angle.
- Any model we don't make ourselves needs a licence that allows this use, recorded in the project.
- Exercises are grouped into families, such as presses and rows, so that a variation starts from a finished loop.
- **Automatic checks:** joints stay within human limits, hands and feet don't slide or pass through equipment, and the end meets the start without a jump.
- **Claude's check:** looks at rendered frames from two angles and notes any doubt about form.
- **Owner's approval:** a review page plays each loop with those notes, and the owner approves it or sends it back with a comment. Only approved loops appear in the app.
- An exercise without an approved loop shows its name, muscles and equipment.

**Trial:** barbell squat, barbell bench press, barbell Romanian deadlift, pull-ups, cable rope pushdown, machine leg extension, dumbbell lateral raise, front plank, burpee and steady-state rowing. The owner judges whether form is clear and the look is good enough. They must also run smoothly on his iPhone. If the trial fails, we stop and choose again before making more.

## 9. Accounts and access

- The owner creates accounts and resets passwords. A new or reset password must be changed at first sign-in.
- Passwords are stored as Argon2id hashes. Sessions use secure, HTTP-only cookies, and repeated failed sign-ins are slowed down. A reset password also ends that **(added)**.
- An admin changes their own password only by giving the old one. For an admin who lost it, a command on the server sets a temporary one **(added)**.
- Every request for training data is limited to the signed-in person. The owner's admin pages cover accounts and loop approval, and never show another person's training.
- TopGYM is never exposed to the public internet.
- **HTTPS:** Tailscale Serve provides it on the server's `ts.net` address. It is required, because browsers keep the screen awake only on secure pages. The `.lab` addresses use plain HTTP and won't do; `topgym.lab` only leads to the HTTPS address **(added)**. Enabling it publishes the server's machine name in a public certificate log.
- **Friends:** each friend installs Tailscale with their own account and accepts an invitation to `home`.
- **Before the first friend joins:** a Tailscale access rule must limit shared users to TopGYM's port. Without it, they could also reach the other services on `home`.

## 10. Technical design

The stack matches BonusGo, so there is one set of tools to maintain.

- **Repository:** pnpm workspace, TypeScript, with `apps/web`, `apps/api` and `packages/shared`.
- **Web:** React, Vite, React Router, TanStack Query, i18next and three.js, which loads only when a loop is shown. A web manifest makes it installable.
- **API:** Fastify, Zod and Drizzle on PostgreSQL.
- **Progression rules:** pure functions in `packages/shared`, with no database or screen code, so every row in §6 can be tested directly.
- **Deployment:** Docker Compose on `home`, with its own database and nightly backups kept for 14 days. The newest 14 backups always stay, however old they are, and backups don't depend on the API running **(added)**. Restoring a backup is tested before friends join.
- **Versions on the server (added):** each is a copy in a folder of its own, with a link to the one in use. Settings, database and backups are outside them. Going back moves the link, and restores the backup from before the update if the new version changed the database.

### Main data

| Item | Holds |
|---|---|
| Person | Username, password hash, language, admin flag |
| Exercise | MoveKit data, how it is measured, Romanian name |
| Loop | Pose file version, status (draft, in review, approved, sent back), notes |
| Program | Owner, weeks, status, position |
| Planned workout, planned block | Order, exercises, circuit settings, rest |
| Target | Program, exercise or circuit, rule, step, limit, current values, miss count |
| Workout, block, set | What was done, copied in full so later program edits can't change it |
| Target change | Result, outcome, values before and after, for §6.6 |

## 11. Testing

- **Rules:** unit tests for every hit, hold, miss and drop in §6, plus corrections and shared targets.
- **API:** tests against a real PostgreSQL database, including that one person can never read another's data and that a retried set is saved once.
- **Whole app:** browser tests at phone size for signing in, doing a mixed workout, losing connection while saving a set, and continuing after a reload.
- **On the owner's iPhone, over Tailscale:** screen staying awake, timers after locking, sound, installing to the home screen and loop smoothness.

## 12. Build order

1. **Core:** accounts, exercise list, program editor, logging, rules for weights and bodyweight, exercise history, and deployment to `home`. The owner starts using it.
2. **Cardio and circuits:** logging, the four timers and their rules. The two-week success test starts.
3. **Friends:** starter programs, records, calendar, weekly sets, Romanian, the Tailscale access rule and a backup restore test. Friends join.

The 10-loop trial runs alongside phase 1. If it passes, the remaining loops continue in batches, with exercises from the starter programs first. No phase waits for loops.

**Later candidates:** AI-generated workouts, custom exercises, offline use, and rest alerts on a locked phone.

## 13. Proposed by Claude

These **(proposed)** items were filled in by Claude and approved with the spec:

1. **Shared targets inside a program:** squats on Monday and Friday with the same sets, reps and rule share one target.
2. **Lighter than planned is a miss**, even when all reps were done.
3. **Drops outside weights:** 10% for reps, holds, distance and time, 5% for pace, and one step back for circuits.
4. **Default steps:** 2.5 kg, 1 kg per dumbbell, 5 s holds, 0.5 km, 2 min, 5 s per km, and the circuit steps in §6.4.
5. **Skipping and restarting:** you can skip a planned workout and restart a finished program from your current targets.
6. **Warm-up sets** exist and count towards nothing.
7. **Weekly sets:** secondary muscles count as half, and cardio and circuits are left out.
8. **Default rest** is 90 seconds.
