# Adaptive training and offline replay

The optional starting assessment appears on the experience step of onboarding. It uses push-up variation, squat support, floor access, pull-up capacity, walking tolerance and recent training. Existing users can keep their current plans. The new generator rules apply when they create a plan. The planner still uses its existing experience, goal and body composition classifications. Body weight alone never authorizes a harder movement.

## From a set to the next workout

1. Today records the reps and load of each set together in account-local SQLite. Values are stored in pounds. Metrics and history retain the previous summary fields. A blank set cannot supply a record weight.
2. Checking the exercise, editing a completed log or completing a workout with logged reps triggers a recalculation for members with plan generation access. A draft with no performance data earns no increase.
3. Only dated, completed strength and accessory entries for that exercise and plan count. The comparison uses up to two distinct training dates. It skips deloads, timed WODs, runs, skipped entries, invalid input and implausible weight changes. An increase needs two complete, uniform successes. A partial miss counts even when the athlete stops after one set.
4. The limiting set drives the recommendation. A shortfall below half the target cuts the working load by about 20%. Below 70% it drops about 10%. A smaller miss drops one step. Steps are 5 lb at 50 lb or more, 2.5 lb at 10–49 lb and 1 lb below 10 lb. Barbell and dumbbell limits still apply. These are product heuristics for testing, not a medical assessment.
5. Selected bodyweight lifts adjust repetitions within the same variation. Harder variations require a new choice. Fixed kettlebells, cardio and WODs do not use the barbell increase rule.
6. Only later unfinished, unlogged work in the same plan may change. The original and most recent automated prescriptions are saved for corrections. Deloads stay lighter. Ongoing plans also consult recent logged load limits when building the next block.

## Training preferences and mid-plan changes

Fixed plans run for 3, 4, 8, 12 or 16 weeks. Race plans still need 4–52 weeks. An ongoing plan creates 12 weeks at a time and appends another block as the end approaches.

| Preference | What the planner schedules |
| --- | --- |
| Traditional | Strength without timed WODs |
| Hybrid | Strength and conditioning, with paced circuits for beginners |
| CrossFit only | One dedicated WOD per training day, plus warm-up and cooldown |
| Bodyweight | No lifting equipment or timed WODs |
| Custom | Zero to the number of training days each week, paired with strength or scheduled separately |

An explicit WOD opt-out in the notes takes precedence. Free text recognizes common phrases. Use the structured controls for equipment, exclusions and frequency. The weekly order minimizes repeated primary lifting patterns across consecutive calendar days, including Sunday to Monday. The available movements, training frequency and fixed weekdays can still force overlap.

In Settings, equipment and session-length changes rebuild upcoming unstarted sessions in the current plan. A temporary schedule is validated inside the SQLite transaction before replacing those blocks. Rest, mobility and logged days keep their existing work. An unlogged manual change can be replaced. Review active injury flags before generating new workouts. A full regeneration archives completed sessions and drafts in Workout Log. Older notes created before the note marker was added cannot be distinguished from generated instructions unless the day has other logged work.

Pausing moves upcoming dates by one to six whole weeks and leaves completed dates alone. The app rejects a pause that would move a log or a fixed race. Returning after a break is a separate, explicit adjustment. For each pair of missed weeks, rounded up, the planner starts one step lower for up to three weeks. A step is 5% of the lower of the planned and feedback-limited weight, rounded down to a load increment. During the return period, main lifts use at most two sets and dedicated WODs use paced intervals instead of benchmarks. These are conservative product defaults. The app does not infer why someone missed a workout.

## Repeat the tests

Use Node 22.13 or later with project dependencies installed. Run `npm run eval:training` for all five suites covering offline behavior, synthetic athletes, progression, preferences and schedule changes. To create the interactive reports, run these commands in order.

```powershell
npm run eval:progression -- .expo/progression.json
npm run eval:beta -- .expo/beta.html .expo/beta.json .expo/progression.json
npm run eval:preferences -- .expo/preferences.json .expo/preferences.html
```

The beta matrix generates five plans for each synthetic profile. The 12-week case also replays three weeks through the workout store. It checks earlier saved entries and non-strength blocks for unwanted changes. The progression suite separately holds the initial target constant, exercises both completion paths and follows a generated ongoing bench plan through week 20. It renders the Today input handlers with simulated native controls. All workout data stays in disposable, in-memory databases.

The preference matrix compares 144 controlled plans with 16 extra setups. Run `npm run eval:changes` for the custom-count sweep, calendar and time-zone transitions, changing gyms, active restrictions, injury flags, partial sessions, history, rollback and Settings controls. It invokes the screen handlers with simulated native controls.

On a physical device, check keyboard dismissal, offline reopening, saved preferences, canceling Redo Onboarding and logging a workout across midnight. Confirm that the next session and the Workout Log reflect the same inputs after restarting the app. The offline checks do not verify billing, App Store approval or physical training results.
