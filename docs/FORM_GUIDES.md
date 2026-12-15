# GritOS movement library

[Browse the movement gallery](demos/gallery.html) or [open individual GIFs](EXERCISE_MEDIA.md). The gallery works from a local checkout, with no server. It has filters, a GIF link for each movement, half-speed playback, and arrow key navigation. The [original five examples](demos/gritos-preview.mp4) are also available as a short reel.

The exercise library’s Form Videos filter lists the locally bundled examples. Each guide uses one silent, looping H.264 file and one still image. The GIFs and combined preview are review copies outside the mobile asset graph. Red and orange indicate selected training targets and supporting muscles. They do not depict measured recruitment, exact anatomical boundaries or individual coaching advice.

## Library coverage

The app bundles 188 demonstrations for the 189 exercises in the built-in catalog. Spear Throw Practice has no local guide. External search results from ExerciseDB have separate IDs and availability. Form video and Photo steps are separate options where both are available. Variations can differ, such as seated and lying leg curls.

The 183 additional loops use an original 3D figure with parametric poses, two-segment inverse kinematics and an orthographic software renderer. Some related drills share the same gait with different stride or timing. One-way movements reset at the end of the action. For holds and stretches, the clip length shows the motion and does not prescribe the hold time. Equipment, contact, motion and muscle overlays are illustrative. Timing and position checks cannot assess exercise technique.

### Rebuild the library

From the repository root, use Node 22.13 or newer, Python 3.9+, and FFmpeg/FFprobe with libx264 and drawtext. The encoder uses Arial Bold on Windows. Set GUIDE_FONT to the absolute path of a suitable bold typeface on other systems. The renderer uses four workers. To rebuild selected movements, pass exercise IDs after all. The first five guides have separate Blender source below.

~~~powershell
node scripts/motion/render.cjs all
node scripts/motion/render.cjs manifest
node scripts/motion/gallery.cjs
node scripts/motion/sheet.cjs 0 36
python scripts/check-guides.py
npm run eval:offline -- --media-report
~~~

The sheet command writes a contact sheet under .expo/motion. The offline suite checks coverage, metadata, distinct files, playback controls, joint reach and floor clearance. The Python check decodes all frames of both formats and measures image changes with the text removed. Technical checks are separate from review by a qualified coach.

The [Turkish get-up position guide](https://www.strongfirst.com/the-turkish-get-up-a-clinicians-perspective/) informed the roll, supported transition and kneeling phases. External demonstrations are linked from the exercise screen where available. All rendered frames are original.

## Original pilot references

| Example | Variation and review focus |
|---|---|
| [Bench press](https://www.strengthlog.com/bench-press/) | Flat bench, planted feet and bar travel. The loop begins after unracking and omits setup and safeties. |
| [Kettlebell swing](https://www.acefitness.org/continuing-education/certified/january-2025/8788/the-ace-do-it-better-series-the-two-handed-kettlebell-swing/) | Two hands, hip hinge, chest-height finish. Only the repeating portion is shown. |
| [Wall ball](https://www.crossfit.com/essentials/the-wall-ball/) | Squat, extension, release, target contact and catch. The target height is illustrative. |
| [Burpee](https://www.crossfit.com/essentials/the-burpee) | Hands down, hop back, chest and thighs down, hop forward, overhead jump and soft landing. |
| [Hip thrust](https://www.strengthlog.com/hip-thrust/) | Upper back supported with a single padded dumbbell, fixed feet and controlled extension. |

## Rebuild the original five with Blender

From the repository root on Windows with Blender 3.4, FFmpeg with drawtext, Arial Bold and Python 3.9 or later, run these PowerShell commands. The render scripts use the shared studio in scripts/form_studio.py. A parameterized skeleton positions each joint. The wall-ball flight follows a parabolic arc. The encoder reverses the motion for the returning half of each symmetric loop. Burpees reuse only the return from the floor and have a separate jump.

~~~powershell
blender --background --factory-startup --python-exit-code 1 --python scripts/render-guides.py -- bench (0..32)
blender --background --factory-startup --python-exit-code 1 --python scripts/render-guides.py -- swing (0..24)
blender --background --factory-startup --python-exit-code 1 --python scripts/render-guides.py -- wall (0..31)
blender --background --factory-startup --python-exit-code 1 --python scripts/render-guides.py -- burpee ((0..35) + (57..87))
blender --background --factory-startup --python-exit-code 1 --python scripts/render-hip-thrust.py -- (0..32)
python scripts/encode-guides.py
python scripts/check-guides.py
npm run eval:offline -- --media-report
~~~

## Review before wider rollout

1. Have a qualified coach check each variation, muscle labels and timing at full and half speed.
2. On an iPhone in airplane mode, open Settings → Exercise Library → Form Videos. Open each exercise and check playback, pause, replay and speed.
3. Verify that Reduce Motion disables autoplay, closing the guide stops playback, a running music app keeps playing and the written cues remain accessible.
