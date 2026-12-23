# 3D Loop Trial Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ten finished 3D loops the owner can judge on his iPhone, to decide whether we make all 711.

**Architecture:** `packages/loops` turns a small pose file into an animated figure with equipment. Movement, checks and drawing are separate, so checks run without a screen. `apps/loop-lab` is a small page for viewing loops, and a script renders contact sheets from it.

**Tech Stack:** TypeScript 7, three.js, Zod 4, Vite 8, Vitest 5, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-23-topgym-design.md` §8.2, and `docs/adr/0002-own-3d-loops.md`.

## Global Constraints

- Poses come from general knowledge of each exercise. Never open, download, trace or compare against MoveKit's clips or posters.
- The figure and equipment are built in code. No outside models in the trial.
- One plain matte figure, dark background, working muscles lit in the accent colour. Primary muscles are brighter than secondary ones.
- A pose file is at most 8 KB. A scene is at most 60,000 triangles.
- Loops pause when reduced motion is on and show a clear still pose.
- The trial does not touch `apps/api` or `apps/web`. It needs only Task 1, Step 1 of the phase 1 plan (the workspace).

## Review Focus

1. **The phone cannot start WebGL, or loses it in the background:** the page shows a message and recovers on return, never a blank box. Pinned in Task 3.
2. **A malformed pose file:** a clear error names the file and field, and other loops still work. Pinned in Task 1.
3. **Hands or feet drift on a bar or the floor:** the checks fail the loop. Pinned in Task 4.
4. **A joint bends the wrong way between two correct keyframes:** checks sample the whole loop, not only keyframes. Pinned in Task 4.
5. **Switching quickly between loops:** old scenes are freed, so memory does not grow. Pinned in Task 3.

---

### Task 1: Pose format and movement

**Files:**
- Create: `packages/loops/{package.json,tsconfig.json,vitest.config.ts}`, `packages/loops/src/{pose,skeleton,sample}.ts`
- Test: `pose.test.ts`, `sample.test.ts`

**Interfaces — Produces:**

```ts
type JointId = 'pelvis'|'spine'|'chest'|'neck'|'head'|'shoulderL'|'shoulderR'|'elbowL'|'elbowR'|'wristL'|'wristR'|'hipL'|'hipR'|'kneeL'|'kneeR'|'ankleL'|'ankleR';
type Vec3 = [number, number, number];                       // metres, or degrees for rotations
interface Keyframe { t: number; ease: 'linear'|'inOut'|'in'|'out'; root: { pos: Vec3; rot: Vec3 }; joints: Partial<Record<JointId, Vec3>> }
interface EquipmentUse { id: string; kind: EquipmentKind; pos: Vec3; rot: Vec3; follows?: 'hands'|'handL'|'handR'|'feet' }
interface Contact { limb: 'handL'|'handR'|'footL'|'footR'; from: number; to: number; on: { world: Vec3 } | { equipment: string; point: string } }
interface PoseFile { version: 1; slug: string; durationMs: number; stillAt: number; camera: { azimuth: number; elevation: number; distance: number; lookAtY: number };
  muscles: { primary: string[]; secondary: string[] }; equipment: EquipmentUse[]; contacts: Contact[]; keyframes: Keyframe[] }
parsePose(json: unknown, fileName: string): PoseFile;       // throws PoseError { fileName, field }
samplePose(pose: PoseFile, t: number): SampledPose;         // t in 0..1; world position and rotation of every joint and item
```

- Rotations are interpolated as quaternions. Contacts are then solved with two-bone inverse kinematics for that arm or leg, keeping the keyframes' elbow or knee direction.
- The skeleton is 1.75 m tall with average proportions.

- [ ] **Step 1: Write the failing tests:** the neutral pose puts the head top at 1.75 m and both feet on the floor; t=0 and t=1 give the same pose for a closed loop; a foot contact stays within 1 mm of its point while the hips drop 40 cm; a point out of reach stretches the limb straight and reports the distance left; *(Review Focus 2)* a missing `durationMs` throws `PoseError` naming the file and field.
- [ ] **Step 2:** Run `pnpm --filter @topgym/loops test`. Expected: FAIL. **Step 3:** Implement using three.js maths only, without a renderer. **Step 4:** Run again. Expected: PASS. Commit "Add pose format".

---

### Task 2: Figure and equipment

**Files:**
- Create: `packages/loops/src/{figure,equipment,muscles}.ts`
- Test: `figure.test.ts`, `equipment.test.ts`

**Interfaces — Produces:** `buildFigure(): Figure` with `apply(pose: SampledPose)` and `light(primary, secondary)`; `buildEquipment(kind: EquipmentKind): { object: Object3D; points: Record<string, Vec3>; solids: Solid[] }`; `EquipmentKind = 'barbell'|'dumbbell'|'flat-bench'|'pull-up-bar'|'cable-stack-rope'|'leg-extension-machine'|'rowing-machine'`.

- [ ] **Step 1: Write the failing tests:** all 16 MoveKit muscle names light at least one part of the body; the triangle limit holds with the heaviest scene; each equipment kind has the grip, seat or foot points its loops need; bars have a 2.2 m length and 28 mm grip.
- [ ] **Step 2:** Run the tests. Expected: FAIL. **Step 3:** Implement: smooth body segments with shaped muscle surfaces on top, so muscles read as anatomy and not as stickers. **Step 4:** Run again. Expected: PASS. Commit "Add figure and equipment".

---

### Task 3: Player and viewing page

**Files:**
- Create: `packages/loops/src/player.ts`, `apps/loop-lab/*`
- Test: `player.test.ts`, `apps/loop-lab/lab.spec.ts`

**Interfaces — Produces:** `mountLoop(canvas: HTMLCanvasElement, pose: PoseFile): { setTime(t: number | 'play'): void; dispose(): void }`; page `/?slug=<slug>` with a list of loops, muscles, a frames-per-second reading and a slow-motion switch; `/?slug=<slug>&t=0.5&view=side` for still images.

- [ ] **Step 1: Write the failing tests:** reduced motion shows `stillAt` and does not animate; drawing stops while the page is hidden; *(Review Focus 1)* without WebGL a message appears, and a lost context recovers; *(Review Focus 5)* after switching loops 50 times, three.js reports the same number of geometries and textures as after the first.
- [ ] **Step 2:** Run the tests. Expected: FAIL. **Step 3:** Implement. **Step 4:** Run again. Expected: PASS. Commit "Add loop player".

---

### Task 4: Checks and contact sheets

**Files:**
- Create: `packages/loops/src/check.ts`, `packages/loops/scripts/{check,sheet}.ts`
- Test: `check.test.ts`

**Interfaces — Produces:** `checkPose(pose: PoseFile): Problem[]` with `Problem { rule; t; detail }`; `pnpm loops:check [slug]` fails when there are problems; `pnpm loops:sheet <slug>` writes a PNG with 8 moments from the front three-quarter view and 8 from the side.

Checks sample 60 moments per loop:

| Rule | Fails when |
|---|---|
| `joint-limit` | A joint leaves its human range, e.g. knee 0–150°, elbow 0–150° |
| `contact-slip` | A hand or foot in contact is over 1 cm from its point |
| `floor` | Any body part is over 1 cm below the floor |
| `through` | A hand, foot or the torso is over 1 cm inside solid equipment |
| `seam` | Any joint differs by over 0.5° between start and end |
| `jump` | A joint turns over 25° between two samples |
| `balance` | Standing with free feet, the combined centre of body and load is outside the feet |
| `size` | The file is over 8 KB |

- [ ] **Step 1: Write the failing tests:** one deliberately broken pose per rule reports exactly that rule; *(Review Focus 3)* a hand drifting 3 cm along a bar fails; *(Review Focus 4)* a knee that bends backwards only between keyframes fails.
- [ ] **Step 2:** Run the tests. Expected: FAIL. **Step 3:** Implement. **Step 4:** Run again. Expected: PASS. Commit "Add loop checks".

---

### Task 5: First three loops

**Files:**
- Create: `packages/loops/poses/{barbell-squat,pull-ups,front-plank}.json`, `packages/loops/poses/NOTES.md`

These cover a loaded standing movement, a hanging one and a still hold.

- [ ] **Step 1: Write the form points first** in `NOTES.md`, three to six per exercise, such as "squat: heels stay down, knees follow the toes, back angle steady, bar over mid-foot".
- [ ] **Step 2: Write the poses.** `pnpm loops:check` passes for each.
- [ ] **Step 3: Look at each contact sheet** against its form points. Fix and render again until each point holds. Write any remaining doubt in `NOTES.md`.
- [ ] **Step 4: Fix weaknesses in the figure now,** before seven more loops depend on it.
- [ ] **Step 5:** Commit "Add first three loops".

---

### Task 6: Remaining seven loops

**Files:**
- Create: poses for `barbell-bench-press`, `barbell-romanian-deadlift`, `cable-rope-pushdown`, `machine-leg-extension`, `dumbbell-lateral-raise`, `burpee`, `rowing-machine-steady-state`; extend `NOTES.md`

- [ ] **Step 1:** Repeat Task 5, Steps 1 to 3, for each loop. Commit each one separately.
- [ ] **Step 2:** For every loop, record how many rounds of fixing it took and which checks failed. The owner needs this to judge the other 701.

---

### Task 7: The owner's decision

- [ ] **Step 1:** Build the viewing page and serve it to the owner's iPhone over Tailscale from this machine.
- [ ] **Step 2: The owner answers for each loop:** is the form clear and right, and does it look good enough? The frames-per-second reading stays at 55 or higher on his iPhone.
- [ ] **Step 3: Report** what the ten took, which kinds of exercise were hard, and a recommendation with a basis: continue, change the figure, or use the fallback in ADR 0002.
- [ ] **Step 4:** Record the decision in ADR 0002. Only a "continue" leads to a plan for the batches and the approval page.
