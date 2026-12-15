# Exercise media audit

Run node scripts/eval-offline.cjs --media-report to refresh.

103 of 189 seeded exercises have paired offline photos and written instructions. The test checks source IDs, distinct JPEG files and nonempty instructions. It cannot assess form quality.

27 external CrossFit demo pages had matching titles and embedded video players on 2026-12-14. Playback requires a connection. 1 original offline GIF with a still frame and written instructions. Animation checks cover file structure. Movement quality and device playback need human review. Remote GIFs depend on provider availability.

## Dumbbell hip thrust

[Looping GIF](../assets/demos/db-hip-thrust.gif) · [MP4](db-hip-thrust.mp4). The red region indicates the main target. It does not measure muscle activation. The still frame shows the top position.

Form references include the [ACE hip thrust overview](https://www.acefitness.org/continuing-education/certified/november-2019/7403/understanding-the-barbell-hip-thrust/), [StrengthLog technique guide](https://www.strengthlog.com/hip-thrust/) and [Verywell Fit muscle overview](https://www.verywellfit.com/how-to-do-a-hip-thrust-techniques-benefits-variations-5076783).

To regenerate the sample from PowerShell on Windows, run Blender 3.4 in background mode with scripts/render-hip-thrust.py and frames 0 through 32, then run scripts/encode-hip-thrust.py with FFmpeg available.

~~~powershell
blender --background --factory-startup --python-exit-code 1 --python scripts/render-hip-thrust.py -- (0..32)
python scripts/encode-hip-thrust.py
~~~

## Missing offline guides (85)

- Push Jerk (push_jerk) · [Demo](https://www.crossfit.com/essentials/the-push-jerk)
- DB Thrusters (db_thrusters) · [Demo](https://www.crossfit.com/essentials/the-dumbbell-thruster)
- DB Snatches (db_snatches)
- DB Clean & Press (db_clean_press)
- Reverse Fly (db_reverse_fly)
- KB Swings (kb_swings) · [Demo](https://www.crossfit.com/essentials/the-kettlebell-swing)
- KB Goblet Squat (kb_goblet_squat)
- KB Clean & Press (kb_clean_press)
- Burpees (burpees) · [Demo](https://www.crossfit.com/essentials/the-burpee)
- Pistol Squats (pistol_squats) · [Demo](https://www.crossfit.com/essentials/the-single-leg-squat)
- Bear Crawl (bear_crawl)
- Pike Push-Ups (pike_push_ups)
- Plank to Push-Up (plank_to_pushup)
- V-Ups (v_ups) · [Demo](https://www.crossfit.com/essentials/the-v-up)
- Hanging Knee Raise (hanging_knee_raise)
- Toes to Bar (toes_to_bar)
- Easy Run (easy_run)
- Interval Run (interval_run)
- Tempo Run (tempo_run)
- Long Run (long_run)
- Sprint Intervals (sprint_intervals)
- Assault Bike (assault_bike)
- Double Unders (double_unders) · [Demo](https://www.crossfit.com/essentials/the-double-under)
- High Knees (high_knees)
- Wall Balls (wall_balls) · [Demo](https://www.crossfit.com/essentials/the-wall-ball)
- Box Step-Ups (box_step_ups) · [Demo](https://www.crossfit.com/essentials/the-box-step-up)
- Barbell Thrusters (thrusters) · [Demo](https://www.crossfit.com/essentials/the-thruster)
- Burpee Box Jumps (burpee_box_jumps)
- 400m Run (run_400m)
- Sled Pull (sled_pull)
- KB Suitcase Carry (kb_carry)
- Overhead KB Carry (overhead_carry)
- Sandbag Carry (sandbag_carry)
- Bucket Carry (bucket_carry)
- Spear Throw Practice (spear_throw)
- Dead Hang (dead_hang)
- Wall Climb (wall_climb)
- Monkey Bars (monkey_bars)
- Machine Row (machine_row)
- Cable Lateral Raise (cable_lateral_raise)
- Broad Jump (broad_jump)
- A-Skips (a_skips)
- Lunge Matrix (lunge_matrix)
- Cossack Squats (cossack_squats)
- Arm Circles + Leg Swings (dynamic_stretching)
- PVC Pass-Throughs (pvc_pass_throughs)
- Samson Stretch (samson_stretch)
- Pigeon Pose (pigeon_pose)
- Thoracic Rotation (thoracic_rotation)
- Easy Jog (easy_jog)
- Strides (strides)
- Push-Up to T-Rotation (push_up_to_t)
- DB Push Press (db_push_press) · [Demo](https://www.crossfit.com/essentials/the-dumbbell-push-press)
- Bulgarian Split Squat (split_squat)
- DB Hang Clean (db_hang_clean) · [Demo](https://www.crossfit.com/essentials/the-dumbbell-hang-clean)
- Chest-Supported Row (chest_supported_row)
- Single-Arm Cable Row (single_arm_cable_row)
- DB Farmer Walk (db_farmer_walk)
- Plate Carry (plate_carry)
- Incline Machine Press (incline_machine_press)
- Bird Dog (bird_dog)
- DB Romanian Deadlift (db_romanian_deadlift)
- DB Single-Leg Deadlift (db_single_leg_deadlift)
- DB Swing (db_swing)
- DB Good Morning (db_good_morning)
- DB Seal Row (db_seal_row)
- Tibialis Raise (tibialis_raise)
- Toe Walks (toe_walks)
- Heel Walks (heel_walks)
- Bodyweight Calf Raise (calf_raise_bodyweight)
- Wall Sit (wall_sit)
- Terminal Knee Extension (terminal_knee_ext)
- Banded Lateral Walk (banded_lateral_walk)
- 90/90 Hip Stretch (hip_90_90)
- Seated Glute Stretch (glute_stretch_seated)
- Clamshells (clam_shells)
- Fire Hydrants (fire_hydrants)
- Adductor Stretch (adductor_stretch)
- Wall Angels (wall_angels)
- Doorway Chest Stretch (chest_doorway_stretch)
- Cat-Cow Stretch (cat_cow)
- Child's Pose (child_pose)
- Cobra Stretch (cobra_stretch)
- Lat Stretch (lat_stretch)
- Wrist Flexor Stretch (wrist_flexor_stretch)
