# GritOS • How Charlie changes a workout

On the [release branch](RELEASE_READINESS.md), free-form cloud requests use the following gates. Only the reduced chat context or the activity description reaches the provider. The app keeps profile details, injury records and workout history local unless the athlete includes details in a message or explicitly shares a report.

~~~mermaid
flowchart LR
  A[Free-form input] --> B{Cloud permission}
  B -->|Declined| C[Local rules]
  B -->|Allowed| D[Check request and signed-in user]
  D --> E{RevenueCat entitlement}
  E -->|No| F[Decline cloud request]
  E -->|Yes| G{Reserve weekly slot}
  G -->|Full| F
  G -->|Reserved| H[Haiku 4.5]
  H --> I[Validate response locally]
  H --> J[Record token counts]
~~~

The athlete chooses when to save a change. Charlie proposes actions using IDs that the phone supplies. The phone builds the buttons, checks the selected action again, and writes to local SQLite.

```mermaid
flowchart TD
  A["Change today's workout"] --> B["Phone gathers the selected day, profile, gear, injuries and recent loads"]
  B --> C["Build eligible swaps and conditioning workouts"]
  C -->|Full day or recovery request| S["Simulate both dates and check adjacent sessions"]
  S -->|Eligible exchange| F
  S -->|Conflict| G
  C -->|Other requests| D["Supabase checks sign-in and calls Claude Haiku"]
  D --> E{"Valid proposal?"}
  E -->|Yes| F["Build button labels from validated actions"]
  E -->|No| G{"Local swap possible?"}
  G -->|Yes| F
  G -->|No| H["Ask for details or show an error"]
  F --> I["Choose a named option"]
  F --> J["Let Charlie decide"]
  F --> K["Keep my workout"]
  K --> L["Save chat receipt only"]
  I --> M{"Recheck workout and equipment"}
  J --> M
  M -->|Stale| N["Stop and ask for new options"]
  M -->|Valid| O["Apply batch and receipt in one transaction"]
  O --> P{"Anything changed since?"}
  P -->|No| Q["Undo available during this chat"]
  P -->|Yes| R["Protect later edits on affected rows"]
  classDef decision fill:#ffdfac,color:#241709,stroke:#bd7b1b
  classDef saved fill:#bfefd9,color:#103528,stroke:#337958
  class E,G,M,P decision
  class L,O,Q saved
```

**Example**   A request to replace a bench press can yield push-ups and dumbbell bench presses if both are eligible alternatives. Choosing push-ups clears the barbell load. A dumbbell substitution asks the athlete to choose a load. Let Charlie decide applies the first valid recommended option, or the first valid option if no recommendation survived validation. It does not make a second model call.

## Follow-ups and full days

Numbered replies and explicit delegation use the latest visible choices. Added constraints trigger a new assessment. For a lower bench weight, Charlie can offer a single upcoming session or a cap that preserves lighter sessions. The recommendation defaults to one session.

A day exchange compares both proposed workouts to their calendar neighbors, including days across a week boundary. Push, pull and legs are broad movement groups. Runs and conditioning contribute, while warmups and cooldowns are excluded. When a conflict blocks a requested swap, Charlie looks within seven days of the first date for alternatives. These are schedule heuristics. They cannot establish recovery or diagnose an injury.

The phone rechecks the saved days, logs and neighboring muscles before writing. Calendar dates and week numbers stay put. Workout titles, focus, phase, styling, rest status and all training blocks move together. A later log can block undo.

## The action interface

| What the athlete wants | Tools and inputs | What is checked |
|---|---|---|
| Replace or skip a movement | swap(row, replacement), removeExercise(row) | Unfinished row, offered alternative and equipment. A skip records SKIP. |
| Adjust a prescription | adjustWeight(row, pounds), adjustReps(row, sets, reps), addNote(row, text) | Numeric bounds, known caps and note length. Weight changes also scale unfinished future occurrences. |
| Change conditioning | swapWod(block, workout), swapWodOnDate(date, workout), removeWodOnDate(date) | Available WOD, supported movements or eligible plan date |
| Add an exercise | addExercise(block, exercise, sets, reps, weight), addExerciseOnDate(date, exercise, sets, reps, weight, blockPreference) | Exercise menu, target, prescription format |
| Rearrange a day | swapDay(date1, date2), clearStrengthOnDate(date), clearWarmupOnDate(date) | Distinct swap dates, unfinished plan days and unambiguous date lookup |
| Reset a lift | resetExerciseWeights(exercise, pounds) | Allowed exercise and load bound. Changes unfinished occurrences from selected date. |
| Update injury context | flagInjury(bodyPart, severity), clearInjuries() | Text and severity or existing injuries. These are athlete reports. |

**History**   Chat sessions use the plan and selected day. The phone restores the latest 20 messages in order. It sends up to eight turns and a schedule window extending 28 days either side of the selected day. Old date-only threads remain in SQLite. A pending choice can reopen against an unchanged workout. Undo receipts live in memory. Chat receipts record what was saved or undone.

## Building a plan

```mermaid
flowchart LR
  A["Goals, experience, days, time, gear"] --> B["Filter catalog and choose split"]
  B --> C["Claude proposes exercise pools"]
  C --> D["Discard unknown IDs"]
  D --> E["Build phases, sets, reps, WOD loads and recovery"]
  E --> F{"Validate schedule"}
  F -->|Pass| G["Commit and activate"]
  F -->|Fail| H["Roll back and keep existing plan"]
  G --> I{"Ongoing and 14 days or less left?"}
  I -->|Yes, when metadata loads| J["Reuse stored selections and current profile"]
  J --> D
```

Fixed durations are 4, 8, 12 and 16 weeks. A race date sets a separate horizon. Ongoing extends by 12 weeks at a time with the same plan ID. Each extension restarts the phase and loading cycle. It does not learn new working weights from training logs. Changing duration in Settings regenerates the schedule after confirmation and archives completed days.

### Choosing a start day and a training mix

Today uses the phone's local calendar. The picker also accepts tomorrow or a future date. Starting on a regular rest day moves the next session into that slot once. Subsequent weeks keep the selected weekdays. An unstarted non-race plan can move to today without another model call. The app rejects a move if the plan contains completed work or recorded exercise results.

For a fresh schedule, use **Settings → New training plan → Generate hybrid plan**. Confirming replaces the schedule and archives completed days. The plan overview reads the WOD type from saved blocks.

| Planner input | Decision |
|---|---|
| Hybrid or CrossFit preference, or notes requesting a mix | Reserve a non-running day for timed conditioning. If there are four or more training days and two non-running slots, reserve two. |
| 30-minute mixed session | Keep one main lift and reserve eight minutes for conditioning. |
| Empty AI pool or no suitable benchmark | Assemble a timed AMRAP or EMOM from menu-approved stations. Display it separately from named benchmarks. |
| Deload or race preparation | Use a shorter circuit. |
| Beginner profile | Use conditioning finishers in place of named WODs. |
| Traditional-only profile or explicit request to avoid CrossFit | Do not schedule benchmark or mixed WOD slots. |

The visual eval includes the first seven days from the real schedule builder using a synthetic five-day Spartan profile. Try each day to inspect its saved blocks and movements. The model fixture supplies no WOD IDs, so the test will fail if the app relies on model selection alone.

## Regression and release checks

Run `npm run eval:offline -- --visual` for an interactive walkthrough in .expo/coach-report.html. Run `npm run eval:offline` with Node 24 and installed dependencies. The harness runs real plan, coach and store code with in-memory SQLite, seeded randomness and synthetic model and auth responses. It advances the clock to 12 successive extension dates with network disabled, loads twice at each boundary, then checks 1,092 distinct days. Expected malformed fixtures produce diagnostic warnings. Run `node scripts/eval-offline.cjs --media-report` to refresh [guide coverage](EXERCISE_MEDIA.md).

The pre-push hook is installed in the original checkout. Other checkouts can copy scripts/pre-push into the local Git hooks folder if no hook is already configured. The CI template in this folder is inactive.

### Before a public release

- Verify a real sign-in and session restoration on the phone. The reported unexpected JSON response was not captured. Offline checks simulate gateway responses.
- Check a real coach exchange, follow-up, dated workout swap, undo and relaunch. Offline checks evaluate the app's handling of responses, not live model quality.
- Verify billing and restore purchases. Live proxy v9 has beta limits disabled. The repository function differs. Verify entitlements server-side and enforce usage independently of client flags and client-writable tables before deployment.
- Review privacy, telemetry, test-account overrides and bundled media credentials. Test sign-out and account switching with separate local histories.
- Test upgrades with existing data, GPS, interruption recovery, background audio, permissions, accessibility, account deletion, and an offline workout. Verify image and video playback on device and review incomplete guides.

## Conditioning and benchmarks

The on-device SQLite catalog is populated from sugarWodData. The prompt menu is a separate, smaller list in wodSeed. A benchmark needs an eligible ID in both, the expected rep pattern, compatible gear, movement access and enough time. The model can suggest IDs for short conditioning blocks. Benchmark selection and retests run locally even if its suggestions are empty.

In a 12-week intermediate or higher mixed plan, the first eligible conditioning slot can be dedicated to [Cindy](https://www.crossfit.com/cindy), [Helen](https://www.crossfit.com/helen), [Annie](https://www.crossfit.com/annie) or [Karen](https://www.crossfit.com/benchmark/karen), in that priority order. The first two compatible choices occupy weeks 2 and 5 and repeat in weeks 9 and 11. Helen and Karen are marked scaled. Karen requires advanced or elite experience. No extra benchmark is forced if the roster is too short. Deloads, taper, beginner protections and run days take precedence.

Weeks 3, 7 and 10 can have a standalone endurance EMOM. A station takes one minute and every cycle ends with a recovery minute. The app subtracts ten minutes for preparation and cooldown, limits conditioning to 30, 45 or 60 minutes for intermediate, advanced or elite profiles and rounds down to whole cycles. These limits are programming defaults. The timer measures the conditioning portion. Transitions, setup and pauses can extend actual elapsed time.

A repeat shows a previous logged score for the same plan, benchmark, movement order, prescribed loads, reps and time limit. Changed loads in the actual log, movement quality and target height still need athlete judgment. A capped for-time attempt does not count as a finish. Standalone library scores are separate from in-plan history. Existing scheduled sessions stay intact when the app updates.
