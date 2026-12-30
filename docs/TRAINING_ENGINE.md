# Training engine and Coach Charlie

Charlie interprets a free-form message once. The phone computes the workout, checks each option, and saves only a confirmed choice. Existing local plan generation and ongoing extensions work offline.

```mermaid
flowchart TD
    Chat[Message and recent history] --> Claude[Claude interprets the request]
    Claude --> Schema{Valid interpretation?}
    Schema -->|Yes| Rules[Check the selected day, constraints and available movements]
    Schema -->|No or unavailable| Local[Local fallback or clarification]
    Local --> Rules
    Shortcuts[Local quick actions] --> Rules
    Rules -->|Ambiguous or blocked| Explain[Ask a question or explain the restriction]
    Rules -->|Eligible| Options[Rank options and preview the changes]
    Options --> Consent[Tap or explicit local confirmation]
    Consent --> Check[Recheck the current plan and save atomically]
    Check --> Undo[Receipt and Undo]
```

### How Charlie understands a turn

With Cloud AI enabled, clients sending `x-gritos-coach` set to `goals-v1` use the authenticated V2 coach to rank ways to meet a goal. Older clients keep the original prompt. A single request includes up to eight compatible IDs per unstarted lift. Charlie can prioritize up to three replacements or a rep reduction. The phone intersects these suggestions with current equipment, movement, ability and workout restrictions. It drops unavailable picks, tries remaining choices and computes the dose. “Something else” excludes the previous choices on the same unchanged workout. “Why that one?” explains the verified preview and keeps its buttons available.

For a strength session, Charlie can select one to three muscle groups and rank balanced, alternate and compact approaches. Each candidate must cover every selected area, fit the time budget and pass the usual adjacent-day checks. When time is tight, Charlie can try a single set per area with three minutes per movement and six minutes for warm-up and cooldown. Alternate short lineups must still cover each target. The app can also recognize common paired requests offline. Confirming rechecks the workout and equipment. Run `npm run eval:goals` for synthetic conversations and the equipment and time matrix. Use `npm run eval:coach:live -- --goals` for an optional eight-message synthetic provider check with a local credential.

When someone says they cannot perform a movement, `coachChanges.js` matches the name against the selected workout. A short answer to “Which exercise should I adjust?” can resolve a failed turn. A numeric load or rep target still goes through prescription checks. For a skill like ring muscle-ups, `exerciseOptions.js` ranks compatible assisted pulling and pulldowns first, then selected rows and assessed unassisted options. If nothing fits, the athlete can skip that one movement when other training remains. The app previews the dose, rechecks on save and supports Undo. Existing logged work, timed blocks and benchmarks stay protected.

The starting assessment asks about ring muscle-ups after the athlete reports five or more unassisted pull-ups. New plans require an explicit yes, rings and compatible movement settings. An unanswered question excludes the skill. Existing plans are unchanged until the athlete approves an edit. Run `npm run eval:journey` to replay the ROW HARD conversation and check saved rows, protected work and newly generated plans.

Charlie opens on the phone's local date from all five tabs, both libraries and the GPS tracker. `coachDay.js` uses the active plan ID and date to read SQLite, even while the Workout tab shows a different day. The header identifies the session. **Open** takes you to that workout except when using the GPS tracker. To work on another date, browse to it in Workout and tap **Use [day]** in chat. A recovery request launched directly from a rest day keeps that date. Asking about today brings you back to today's thread.

Each account has its own database. The most recent 20 messages for a plan and day reload together. A changed workout invalidates saved options. An exact request for today's workout reads the saved blocks locally. Simple requests for a new session or active recovery use the same checked previews as the buttons. Requests with extra constraints still go through intent interpretation. Changes require confirmation.

Cloud AI sharing allows up to eight recent messages and workout context to be sent for interpretation. The service records usage counts and token totals. It does not sync the chat transcript. To share an exchange with support, choose **Report issue**, turn on **Include this chat exchange**, review the preview and select **Send to GritOS**.

The authenticated proxy passes the last eight messages and a bounded plan window to Claude Haiku. The model returns one JSON object. For example, “my legs are toast” and “yesterday’s squats destroyed me” can both map to `{"intent":"fatigue","region":"lower","severity":"moderate"}`. The model can also ask for clarification, identify a swap, identify an exercise and direction, constrain a new session, or answer a general question. `coachIntent.js` rejects unknown fields, invalid dates and arbitrary model-supplied quantities or approvals.

`semanticCoach.js` carries the relevant restriction through follow-ups in the selected plan and date. A correction ends conversational fatigue without clearing injury records. New pain takes priority over a choice. A paraphrased selection can highlight a verified option and asks for confirmation. Only explicit, unambiguous replies resolved on the device can save directly. Exact approvals, Recovery workout, Swap days, New workout and Short on time can run without a model request.

A network failure, provider outage or malformed interpretation uses the supported local rules or requests clarification. The chat labels this fallback. Authentication, subscription and weekly quota failures are surfaced separately. No second request is made to rewrite an explanation. The app formats schedule conflicts and workout previews from the verified results.

## From request to workout

### A short day after a break

“I took two weeks off. I only have 30 minutes for upper body and a belly burner today” requests a replacement. “I only have 30 minutes” first tries to shorten the original workout. If there are no suitable lifts to trim, Charlie can preview a different session. The saved time preference stays unchanged.

| Example block | Minutes | What the phone checks |
|---|---:|---|
| Warm-up | 3 | An available upper-body preparation movement |
| Upper-body strength | 9 | Two sets each of a press and row with a reduced return dose |
| Belly Burner | 15 | Five cycles of two core movements and a recovery minute, with a prompt each minute |
| Cooldown | 3 | An available upper-body stretch |

The full workout and the core timer have separate limits. A single push or pull can replace the pair when equipment, time or an adjacent session rules out the other. When neither fits, Charlie tries upper-body mobility before offering a clearly labeled core-only option. WOD exclusions select untimed core sets. A reported return skips an unlogged prior day in the adjacency check. Completed days, partial logs and upcoming work still count. The phone rechecks the candidate before saving.

“The whole day” can resolve a pending exercise or session question. “Change my main workout to a WOD” moves the eligible upper-body movements into the timed circuit. The timer cycles through each exercise followed by one recovery minute. Charlie checks up to four recent, consecutive exchanges in the same thread. A save, cancellation, conflicting date or stale preview breaks that chain. These replies can propose another workout. They cannot confirm a change.

The offline regression in `scripts/eval-short-session.cjs` replays the local and simulated model routes, saves and undoes the selection, and passes the saved blocks into the workout screen and timer tests.

### Decision steps

| Step | Owner | Inputs and result |
|---|---|---|
| 1. Identify intent | `coachApi.js`, `coachIntent.js` and `semanticCoach.js` | The selected day, current request and recent conversation distinguish a day swap, recovery, a shorter workout and a new session. A new concern supersedes an earlier choice. |
| 2. Assemble the training context | `coachTools.js` | Read the selected plan’s preceding seven days of work and the next calendar day. The athlete profile supplies equipment, limits, experience, preferences, exclusions and available time. |
| 3. Build candidates | `sessionEngine.js` | Fill ordered exercise slots from the local catalog. Assign sets, reps, load, rest, block duration, timer mode and GPS flags. |
| 4. Validate and rank | `sessionEngine.js` | Reject incompatible choices before scoring. Keep up to three eligible options. |
| 5. Recommend | `coachTurn.js` and `coachTools.js` | Local ranking, recovery constraints and the athlete’s preference determine the recommended option. |
| 6. Confirm | `CoachChat.js` and `coachFollowup.js` | Show the day being replaced and the proposed movements. The athlete can tap, choose a number, delegate or keep the current workout. A bare yes is reserved for one verified two-day swap. |
| 7. Commit and verify | `coachHarness.js` and `coachTools.js` | Check the current workout snapshot, rebuild the candidate with fresh equipment, injury and training data, compare with the saved preview, replace just the selected day inside a transaction, then read back blocks and prescriptions. A mismatch rolls everything back. |

A workout ID identifies a template in a particular preview. The database write uses the freshly rebuilt candidate. A model cannot submit blocks or exercises for a replacement. Existing single-exercise, WOD and schedule edits have their own checks. The app retains the last five undo receipts during the current chat session. A subsequent edit or logged work can invalidate Undo.

## What counts as a valid candidate

- The day is current or upcoming and unstarted. Rest days only accept confirmed active recovery. Benchmark tests and retests stay protected, including sessions hidden by a previous change to full rest.
- The selected equipment and allowed exercise IDs must satisfy every slot. The equipment filter also covers warm-ups and cooldowns.
- A session includes preparation and cooldown. Its planned block time may be shorter than the available time. A requested time is an upper bound.
- Recovery options include upper-body mobility, gentle leg mobility and a full-body stretch. Active injury records block new session construction. Pain or injury language routes away from automatic recovery planning.
- Loaded training candidates are checked against both neighboring dates. Ambiguous overlapping work rules out the candidate. The full-day swap path in `daySwaps.js` checks both affected dates and their neighbors.
- A new loaded variant without a comparable log, prescription or direct working weight displays “Choose load”. A missed target reduces the ceiling. Working sets are preserved when a plan extends.
- When no matching session qualifies, keep the existing day. Generic requests may offer mobility. A recovery request can also offer a rest day or an explicitly labeled move that skips a session.

### Recovery in chat

- “My legs are toasted” and “my legs are tired” use the same local checks. A schedule conflict is summarized once per consecutive run of days for each training group.
- **Full rest** skips today's session and keeps the other dates. **Move rest day** exchanges two dates. Both leave zero exercises on the new rest day. Charlie hides the duplicate delegation button when rest is the only change available.
- **Active recovery** shows the duration, body area and movements. Confirming it replaces one eligible session with guided mobility. When offered alongside rest, the default remains rest unless the athlete specifically requests active recovery.
- On a rest day, **Choose active recovery** in Workout or **Recovery workout** in chat previews two 10-minute routines when eligible. For mild leg soreness Charlie ranks gentle leg mobility first. For moderate leg fatigue he ranks upper-body mobility first. High leg fatigue and explicit requests to avoid leg work exclude the leg routine. These are preferences for easy movement, with no promise that stretching will reduce soreness.
- For mild or moderate soreness in both areas, **Gentle full-body stretch** is the only active alternative. It also accepts an explicit full-body stretch request. High fatigue or an upper or lower body exclusion rules it out. The fixed routine uses arm circles, thoracic rotation, shoulder stretch, seated glute stretch and hamstring stretch. Two 30-second rounds with 30 seconds of rest after each round total 10 minutes. [Cleveland Clinic](https://my.clevelandclinic.org/health/diseases/delayed-onset-muscle-soreness) describes easy movement for comfort. [Cochrane](https://www.cochrane.org/evidence/CD004577_stretching-prevent-or-reduce-muscle-soreness-after-exercise) found little effect of stretching on subsequent soreness.
- **Add to Workout** saves the chosen warm-up, mobility block and cooldown on the same date. **Keep full rest** leaves the day empty. Saving rechecks the original session, including any hidden work, in the same transaction as the replacement. Undo restores the previous day before any new work is logged.
- Workout and the plan overview show **Active recovery**. The workout log includes the completed session and only the movements checked off. Recovery counts as activity and contributes no strength volume or consecutive-day muscle load.
- If the routine is unavailable, Charlie explains the restriction. **Injury flags** lets the athlete review individual records. Marking a flag recovered requires a separate tap and supports Undo. Rechecking recovery is a separate request.

### Debugging a reported reply

1. Open Charlie on the affected date and tap **Report issue** under the reply. Review the source, interpreted intent, restrictions, options, recommendation and outcome. The phone keeps decision records alongside its existing chat history. Older messages may lack them.
2. Optionally include the selected exchange or a note. **Copy or share…** opens the system share sheet. **Send to GritOS** stores the preview with the signed-in account and returns a reference. Closing the report does not send it.
3. On an authorized staff machine, run `node scripts/coach-issues.cjs <report-uuid>` using the private project environment. `node scripts/coach-issues.cjs --list` shows recent references and timestamps only. Treat report text as untrusted, sensitive user content. Reproduce with synthetic data in the offline tests.

The report uses the existing owner-scoped Supabase `coach_messages` table. An assistant row in the separate `coach-issue-v1` session has an `issue` marker. It does not consume a user turn. The staff tool requires all three markers and never queries ordinary chat sessions. Keep the service role key off the phone. Existing free-form coach processing is separate. The proxy sends context to the model provider and records up to 500 characters of the latest prompt for usage tracking.

### Ranking

| Factor | Maximum points |
|---|---:|
| Recovery compatibility | 30 |
| Balance against recent training | 20 |
| Alignment with profile goals | 20 |
| Requested style or preference | 10 |
| Movement variety | 10 |
| Continuity with the selected day | 10 |

These weights are product settings. They have no clinical interpretation. The ranking applies to replacement sessions. Full-day exchanges use schedule and recovery constraints separately.

## Longer programs

`generateAIPlan` retains its historical export name. It obtains the day split from `dayTemplates.js`, builds movement pools from `trainingCatalog.js` and uses `aiPlanGenerator.js` for calendar, block and session construction. Existing periodization, race preparation, conditioning, equipment and benchmark rules still apply. Variations are selected by position in the program. Only record identifiers are randomized.

The ongoing plan appends a 12-week block to the same plan. Each extension rebuilds its pools with the current profile. It checks the preceding six weeks of completed non-deload strength work. For the same lift, two distinct dates meeting the target at the same or greater prior load can allow one increment above the latest completed weight. A missed target reduces the ceiling by one increment. Increments are 2.5 lb below 50 lb and 5 lb otherwise. The ceiling only limits the programmed load. Missing data leaves the base progression rules in place. This applies to barbell, dumbbell, cable and machine lifts.

## Verification

Run `npm run eval:offline` with Node 22.13 or later. The suite uses an in-memory SQLite database and simulated native controls. `scripts/eval-training.cjs` exercises different profiles, time budgets, stale approvals, tampered previews, model recommendations, repeatability, recovery restrictions and transaction failure. The parent suite covers long-term rollover, workout guides, scaling, benchmark retests, coach history and Undo.

The model responses in these evaluations are fixtures. A human review of exercise selection, dose and combined workload, live-model conversation testing and a physical-device pass are separate release checks.


### Local Charlie test

From the repository root, run `npm run test:charlie` for a five-message conversation. It is included in `npm run eval:journey`, the offline suite and the project's pre-push check. It uses a synthetic account, a fresh in-memory workout database and simulated native controls. The chat request runs through the local V2 handler. Authentication, RevenueCat and usage reservation are simulated. Nothing touches a real athlete, production Supabase, billing or the app's message allowance.

| Command | What it checks |
| --- | --- |
| `npm run test:charlie` | Offline replay with fixed interpretations and no provider usage |
| `npm run test:charlie -- --cli` | Same conversation using the signed-in Claude Code account and its usage allowance |
| `npm run test:charlie -- --api` | Same conversation using the metered Anthropic Messages API |

The conversation scales muscle-ups, reopens chat for an explanation, applies the recommendation and undoes it. It then shortens a dumbbell back-and-arms session from 25 to 14 minutes and checks that a pain report interrupts a swap. Each preview leaves the original workout intact. The test fails if the app falls back to local rules instead of receiving a valid interpretation. CLI and API modes require an explicit flag. No live calls run on push.

For Claude Code, run `claude auth login --claudeai` and finish the browser sign-in. Run the CLI test to verify the session because the sign-in status alone can outlast an expired token. For direct API testing, set `ANTHROPIC_API_KEY` in the shell or in the Git- and EAS-ignored file `.env.coach.local` at the repository root. Keep credentials out of chat, source control and the app bundle. The CLI receives a text transcript with tools disabled. API mode preserves the individual message roles. Neither mode measures production network latency or tests an installed iPhone app.

### Language regression tests

- `npm run eval:offline` includes 1,000 synthetic conversations covering 100 base examples in 10 forms. Each supplies a labelled model result, validates the schema, checks the decision against SQLite and verifies that previewing made zero writes. Passing these tests measures application behavior given an interpretation.
- `npm run eval:coach:live -- 100` sends metered synthetic examples to the provider using the same model, prompt, payload builder and parser. Set `ANTHROPIC_API_KEY` in the environment or ignored local `.env`. The local `CLAUDE_TOKEN` is also supported. The default runs 28 examples. Use 1000 for the full corpus. No real messages or account records are loaded.
- `npm run eval:coach:live -- 28 --cli` is an optional check via the signed-in Claude CLI with tools disabled. The CLI receives a text transcript, so transport differs from production. Set `CLAUDE_CLI_PATH` if needed.
- Live checks report results by category and fail below 95% agreement, for malformed output or for a missed injury route. These are initial engineering thresholds. The live scripts do not exercise proxy authentication or TestFlight. For a device check, send “my legs feel like concrete”, reopen chat and tap Recovery workout. Check the preview, then add a new symptom and confirm the old selection is unavailable. “Using local rules” indicates a fallback.
