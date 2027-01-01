# Independent workout review

**Follow-up from the final [athlete sweep](ATHLETE_SWEEP.md).** The independent observations below predate the final scheduling pass. The repeat-lift and lower-body interval counts both fell to zero under the same checks in the final 180 plans. The race-readiness and device caveats still apply.

**January 1, 2027 · GritOS 1.0.0 · local changes against 0f4e8e6**

I reviewed the saved workouts for 156 baseline plans, then repeated the checks on an expanded set of 180 plans covering 8,409 training days. I also generated 17 separate 12-week plans to isolate race selection, equipment, experience and body weight. All profiles were synthetic. This review used in-memory SQLite and the app's timer calculations. It did not involve live athletes or an installed phone.

## Before and after

| Area | Original behavior | Result after changes |
|---|---|---|
| Running only | 446 of 858 training days lacked a GPS block. | All 1,615 training days across 36 plans had only running or walking between preparation and cooldown, including all 858 original days. |
| GPS timing | 192 of 824 timers exceeded the cap. In 225 of 412 interval workouts, round distances disagreed with the total. | All 2,095 timers matched the saved block duration, even without clipping. All 793 interval blocks included the expected walks, including the last one. |
| Race selection | Identical 5K and marathon schedules. A General Fitness athlete choosing Spartan Super got no GPS days. | With the Running style, week nine used 60 seconds running and 60 walking for the 5K, versus 75 and 45 for the marathon. The Spartan Super profile received 24 runs over 60 training days. |
| CrossFit only | 992 of 1,009 endurance EMOMs inserted recovery minutes absent from the instructions. | All 1,124 training days had a warm-up, one WOD and a cooldown. Across all styles, 1,342 EMOMs fit complete station cycles with the intended recovery minutes. |
| Strength | A 180 lb bench, 95 lb overhead press and 285 lb deadlift yielded 90 lb per hand for a dumbbell push press and 190 lb for a dumbbell Romanian deadlift. | The corresponding first-week targets are 55 and 95 lb per hand. No tested numeric equipment ceiling or phase limit was exceeded. All 207 plate pinch holds prescribe 15 seconds per set. The race-prep unit test retains carry distances. |

## What the workouts looked like

- **New and experienced athletes.** A 310 lb beginner in `heavy-park-new-8w` started with two sets of six wall push-ups and two sets of five supported squats. An advanced athlete of the same weight in `heavy-active-8w` had bench targets of 240, 240, 240 and 195 lb in the first four weeks. The profiles also differed in goals, ability and equipment.
- **Limited equipment.** The restricted bands-only plan originally repeated calf raises and standing marches. It now opens with six band pull-aparts, six tibialis raises and standing marches. Its small exercise pool still limits variety.
- **Progression.** The five-year home lifter reported a 155 lb bench. Week 15 fell from 205 lb to 180 lb for three sets of six, followed by 135 lb in week 16. The ten-year gym lifter started at 115 lb and eased to 95 lb in week four. Training years and coaching experience were notes. Structured experience and ability settings drove the comparison.
- **Conditioning.** The elite coach opened with Cindy. The restricted CrossFit beginner got marching, supported squats, wall push-ups and calf raises. Across six advanced hybrid endurance plans, 239 training days included 134 runs and 94 WODs. The first-time runner opened with five cycles of 45 seconds jogging and 75 seconds walking.
- **Rest and time.** No labeled session exceeded the athlete's budget. A separate estimate flagged eight main lifting blocks before changes and none after, using minimum rest between sets, two seconds per rep and five seconds for a 3-1-1 tempo. Distance carries and transitions were excluded. No last-set AMRAP prompts remained on deload days.

## Charlie and remaining risks

All 22 offline conversations passed across 44 turns, including 33 simulated interpretations, eight local replies and three deliberate outages. Eleven confirmations and undos restored the original rows. Three outdated proposals were blocked after gear changes, a new injury flag or a partial log. During outages Charlie initially missed reports of a tearing sensation or a knee giving way. Both now stop the edit.

Review the 128 instances of a main lift repeated on consecutive dates and 52 sessions pairing lower-body lifts with intervals. These are coaching judgments. A 30-minute running-only marathon session leaves just 20 minutes for the run. The paired Bodyweight plans still gave the same run durations for both races at that limit. Matching a time cap does not establish race readiness. Check real device cues and existing saved workouts separately.

## Reproduce

Run `node scripts/eval-athlete-sweep.cjs`, `node scripts/eval-strength-loads.cjs` and `node scripts/eval-coach-athletes.cjs` from the repository root. The sweep includes fixed and ongoing plans. I rechecked its exported rows using `plannedSegments`, `wodStations` and `wodRecoveryMinute`.

For the separate race comparison, use seed 4242, a January 4 start, a March 29 race, Endurance, advanced experience, strong running and 30 minutes each Monday, Wednesday and Friday. Leave notes blank. Change only the race within each style, testing both Bodyweight and Running. For the dumbbell comparison, use elite experience, Traditional Gym, Get Stronger, a full gym, Monday through Saturday and 90 minutes. Add squat 240 lb and row 135 lb to the working weights above.
