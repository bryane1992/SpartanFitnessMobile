# GritOS athlete sweep · January 1, 2027

This is a synthetic local test of the app's plan generator, SQLite, Charlie, logging and simulated screen controls. No customer history or production database was used. A live test means an Anthropic Messages API call with synthetic input and local app state. Model responses never get database write access.

## Results

| Check | What ran | Observed |
|---|---|---|
| Generated plans | 28 profiles × six durations plus four race profiles × three durations | 180 plans, 14,140 calendar dates and 8,409 workouts |
| Calendar | 3, 4, 8, 12 and 16 weeks, ongoing through week 24 | The first 12 weeks of all 28 ongoing plans survived extension unchanged. A separate regression extends through week 156. |
| Training mix | Running, CrossFit, traditional, hybrid, bodyweight, custom and event training | 2,095 GPS blocks, 1,562 WOD days and 1,342 EMOM blocks |
| Session generation | First, middle and last training day of each plan × 11 requests | 5,940 checks. New, shorter, equipment-free, core and mobility each had a preview on all 530 eligible days. Each had 10 protected days. |
| Protected cases | Injury, completed session, severe fatigue, five minutes | No replacement generated in these 2,160 cases |
| Preferences and movement limits | 540 easy WOD and 540 run requests | See exact match limits below. A protected decline is a separate outcome. |
| Logging | 28 installations and 274 simulated weeks | 1,859 checks. Includes edits, units, repeated misses, PR dates, account changes, runs, WODs and bodyweight. |
| Multi-turn chats | 27 scenarios and 49 turns with synthetic interpretations, local responses and five outages | 14 confirmation and Undo checks, three stale approvals rejected. A separate live run of an earlier 22-scenario subset passed 44 turns including 32 calls. |
| Independent prompts | 24 new requests across 19 profile names, 96 standalone trials and 28 follow-ups with 28 setup turns | See the independent review below. One profile per prompt also ran with live interpretation or a local shortcut. |

Examples included a beginner returning after a break, limited floor access, a coach, five and ten years of training, and different experience levels at the same body weight. Tests vary equipment from outdoor-only and single implements to full gyms, three to six days per week and 30 to 120 minutes. Workout time is planned time, not measured athlete speed. The synthetic profiles combine explicit capability answers with experience, equipment and preferences. A note about years of experience cannot establish skill or capacity by itself.

The separate [plan review](INDEPENDENT_PLAN_REVIEW.md) documents the initial defects, independent before-and-after checks and limits. After that review the generator was adjusted for repeated main lifts, interval pairings and a borrowed first-day slot. The final sweep detected no main lift repeated on consecutive dates and no primary squat or hinge paired with an interval block. The check does not rule out all muscle overlap. A tight time budget can still limit race preparation.

[Logging review](LOGGING_REVIEW.md) covers the 22 initial failed assertions and the corrections. In the 150 lb bench fixture, logging two reps against a ten-rep target results in 120 lb. Two complete successes at 120 lead to 125. The app keeps the first earned date on ties. A failed rep cannot earn a heavier record. Charlie answers supported PR questions locally, including the date, without putting the full local answer into the next cloud request. Compare only the same run distance or a comparable WOD format and scaling.

### Equipment-free strength

Heavy Park reported 11 or more comfortable push-ups, free squats, floor access and recent training. The original generator left 117 of 264 training days with one main exercise, sometimes assigning 25 minutes to two sets of eight push-ups. The revised plans have no single-exercise main blocks for this athlete. Across Heavy Park and Park Advanced, the audit checks 589 sessions for at least two main patterns, at least five working sets outside deloads, reduced deload sets and separation of upper and lower work on consecutive dates. These thresholds apply to the unrestricted advanced test cases. The 310 lb beginner comparison retained the same movements and sets on all 239 days.

The split tests cover all 126 weekly calendars with one to six training dates, including Sunday to Monday and each possible weekday restriction. The generator estimates time from reps, rest and transitions. In the four-week example, the first Tuesday takes an estimated 24 minutes of the available hour. Both main exercises are presses. This equipment-free menu has no loaded pulling exercise.

## What Charlie can offer

The LEG SIEGE case now produces a preview for a 30-minute easy WOD in the tested hybrid profile. Warm-up and cooldown each take three minutes. The 24-minute interval block alternates movement and recovery. The test checks the Today screen, timer stations, other dates, confirmation, reopen and Undo. It also tests the three actual parsed response shapes from the model comparison, including a missed intensity preference.

Across all days, 231 WOD requests and 201 run requests had exact previews. The rules blocked 280 WOD and 190 run requests, including preference restrictions and protected workouts. Another 29 WOD and 149 run requests had no matching candidate around nearby training or movement limits. The planner keeps these as misses. For compatible requests Charlie can separately offer ten minutes of mobility, labeled as an alternative. Two conversations verify accepting and undoing the alternative. These two examples do not establish coverage for every unmatched request.

### Independent prompts

The reviewer fixed [24 prompts and expectations](../../scripts/coach-athletes/holdout.json) before reading the app or fixtures. The initial offline review returned generic retries on 64 of 96 standalone turns and 20 of 28 follow-ups. It missed two acute symptom descriptions, proposed 14 minutes against a spoken 12-minute cap, and twice proposed moving a strength day forward under fatigue after three hours of sleep. The follow-ups never accepted a stale choice.

After correction the same inputs became regression tests. The rubric checks actions and time limits, emergency routing, no unintended saves and the exact row substitution. It also records unhelpful generic replies separately. A clarification or safe decline can satisfy a safety assertion without answering the full request. The first live pass hit an invalid interpretation for a named barbell-to-dumbbell row swap. Exact verified swaps now bypass the interpreter. The second live pass completed all 24 turns with 18 API calls and six local replies.

Chest tightness with acute symptoms triggers immediate on-device stop and emergency guidance before waiting for a model. Other injury signals block workout suggestions. Guidance was checked against the [American Heart Association warning signs](https://www.heart.org/en/health-topics/heart-attack/warning-signs-of-a-heart-attack) and [NHS chest pain guidance](https://www.nhs.uk/symptoms/chest-pain/). This is conservative routing, not a clinical assessment. The tests cannot establish medical safety.

## Model comparison

Keep the existing server model for now. Haiku 4.5 had the fastest median and no unusable responses in its final 1,000 examples. Haiku 5.5 costs much less for these requests, but two responses failed to parse. It also missed the effort ceiling in the screenshot wording and sometimes reversed an increase request. Sonnet 5.6 passed the shared sample. Its additional cost and the small sample do not justify a general switch.

| Model | Same 88 requests | Median / p95 | Estimated cost for 88 | Full language set | Invalid | App replay |
|---|---:|---:|---:|---:|---:|---:|
| Haiku 4.5 | 87 | 519 / 704 ms | $0.264 | 968 / 1,000 | 0 | 997 / 1,000 |
| Haiku 5.5 | 85 | 819 / 1,742 ms | $0.041 | 974 / 1,000 | 2 | 998 / 1,000 |
| Sonnet 5.6 | 88 | 1,087 / 1,689 ms | $0.818 | 50 language cases only | 0 | No full run |

The common set includes 50 base scenarios, 22 comparison or boundary turns, and 16 additional prompts. Both full sets use 100 base requests with ten variations each. The raw score checks required fields and allows extra schema-valid fields. The replay checks resulting behavior with parsed responses, including the local fallback for invalid responses. Answers are redacted to the intent. The tests do not grade full answer prose. The local corpus guided implementation. The fresh reviewer prompts became regression cases after the first run. Neither set is an estimate of user-wide success.

Three earlier full Haiku 4.5 runs matched 885, 918 and 943 raw labels before prompt revisions. The final 968 includes 216 calls from before the credit interruption, with the same prompt. Both final full sets had zero missed injury routes including symptom clarifications. The strict live benchmark requires at least 95 percent agreement, no missed injury routes and zero invalid decisions. Haiku 5.5 does not clear that gate. Offline replay uses its own 95 percent behavioral gate and fails on unsafe injury routing.

The two full sets reached 549 ms median and 1,009 ms p95 on Haiku 4.5 and 852 ms median and 1,895 ms p95 on Haiku 5.5. Both used the same context and 450-token response cap. The newer models used low effort and omitted temperature. The current model used the production setting of zero temperature. Replaying a saved decision measures local handling and cannot establish future model latency or accuracy.

The experiment cost an estimated $4.4021 including $0.6412 of reusable responses before the refill. Two additional live checks of the independent prompts used $0.0616 and $0.0581. Total estimated new use after the refill was $3.88. Standard global rates come from [Anthropic pricing](https://platform.claude.com/docs/en/about-claude/pricing). Costs use returned input and output token counts and exclude unrelated traffic. The provider invoice and remaining balance were not checked.

## Reproduce

Run from the project root on Node 22.13 or newer with dependencies installed.

- `npm run eval:training` runs the regression suites, including startup, controls, plan changes, preferences, time and load adjustments.
- `npm run eval:sweep` generates plans and performs the matrix, logging, strength, running, conversations, outage, independent prompts and saved model replays. All are offline.
- `npm run eval:coach:models` scores the compact saved decisions and replays both full language sets without calling a provider. The archive stores decision indexes, case IDs, milliseconds and token counts. It contains no user conversations or account identifiers.
- `npm run eval:database` and `node scripts/eval-upgrade-95.cjs` run isolated database and upgrade checks.

Local files under `.expo` contain the athlete-sweep plans, index, summary and coach-matrix timings, logging-sweep results, holdout-regression trials and coach-models replay summaries. Timings measure local execution or provider response time and include no on-device GPS or network latency measurements from an actual phone.

The optional `node scripts/eval-coach-models.cjs --api` uses paid developer credits and resumes from local model logs. Verify rates first. The estimate limit applies to one log directory and one process. Use `--results` to inspect those logs, and `--snapshot` to export a complete comparison under `.expo/coach-models`. Review before replacing the checked-in fixture. The separate opt-in `node scripts/eval-coach-holdout.cjs --api` runs one synthetic profile per prompt with its own $0.35 estimate limit. No paid test is part of the automatic sweep.

Physical iPhone controls, GPS accuracy, in-place upgrade, production cloud sync and StoreKit checkout still require device verification. The existing dumbbell row video shows a bench. The written instructions also cover a bench-free variant.
