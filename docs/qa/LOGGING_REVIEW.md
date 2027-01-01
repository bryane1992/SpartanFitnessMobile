# Workout logging and personal records

**January 1, 2027** · The expanded offline sweep passed **1,859 of 1,859 assertions** in 5.58 seconds on Node 24.4.1. It ran the app’s SQLite schema, store actions and local Charlie record lookup in 28 isolated installations. The 274 weekly fixtures comprise 20 twelve-week lifting sequences, four bodyweight weeks, 22 running weeks and eight scheduled WOD weeks. Additional cases cover edits, account changes, manual entries and record comparisons.

The initial run passed 1,758 of 1,780 assertions. All 1,740 checks of the weighted cycles passed from the start. The 22 initial failures included repeated cases of the same defect. Additional tests were added during the review, so the two totals cover different suites.

| Area | Observed before correction | Verified behavior |
|---|---|---|
| Lift progression | The weighted cycles already handled misses, partial successes, lighter sets and caps. | Twenty combinations of starting load, unit setting and equipment ceiling preserved prior logs and produced the expected next load. |
| History and corrections | A stale edit could block completion. Replacement plans lost records from the PR board. Skipped rows could count as gains. | Stale edits cannot change the wrong row or plan. Completion uses the saved sets. Archived and custom records keep the first date earned on ties. Missing weeks show no delta. |
| Manual Track and Stats | A zero-rep heavy attempt could borrow reps from a lighter set. Bodyweight rows disappeared. | Only successful sets contribute manual loads. Kilograms survive a switch of units during entry. Rep-only history and one-rep misses appear in Stats. |
| Runs | The chart kept the oldest 16 weeks and could display 60 seconds in the seconds field. | It shows the latest 16 weeks in order. Faster pace is green, with distance and pace in the chosen units. |
| WODs | The log printed `NaN rounds` for extra reps. An EMOM could win best AMRAP. A partial time could beat a finish. | Comparable scheduled attempts use the same movements, loads, scheme and cap. Lower completed times win. Higher rounds then extra reps win. RX and scaled library results stay separate. |
| Charlie | The local last-workout summary did not answer named PR queries. | Local read-only queries return dates, recorded loads, bodyweight sets, named WOD scores and matching whole-run times. Unknown targets return no match. |

## Replay

From the repository root with dependencies already installed and Node 22.13 or newer, run the following commands. The first writes counts, failures and elapsed seconds to `.expo/logging-sweep/results.json`. Each command exits unsuccessfully on assertion failures.

```sh
node scripts/eval-logging-sweep.cjs
node scripts/eval-progression.cjs
node scripts/eval-schedule-changes.cjs
node scripts/eval-plan-settings.cjs
node scripts/eval-release.cjs
node scripts/coach-journey/eval.cjs
```

All six commands passed. The logging sweep simulates local late evenings in New York across the spring clock change. The schedule-change suite also exercises numeric rounds saved before and after plan replacement.

## Interpretation and limits

- The weekly fixtures use controlled prescriptions and recorded results. They test the app’s decisions and persistence. They cannot predict an athlete’s progress.
- Charlie compares whole runs within the smaller of 0.005 mile and 0.2% of the requested distance. It does not estimate intermediate splits. GPS accuracy and event certification remain unverified.
- The library compares recognizable time, rounds-plus-reps and total-rep scores. Free-form scores, manual Track WOD notes and EMOM intervals do not qualify as timed records. Manual strength sessions retain a maximum and rep summary. Older summaries cannot reconstruct each set’s load.
- Native UI controls are simulated. The sweep used no live athlete data, billing service or language model. On-device keyboard behavior, sensor capture and production sync remain outside this review.
