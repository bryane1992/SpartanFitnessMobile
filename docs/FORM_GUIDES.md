# GritOS form video pilot

[Play the five exercises in sequence](demos/gritos-preview.mp4) or [choose an individual loop](EXERCISE_MEDIA.md).

The exercise library’s Form Videos filter lists the locally bundled examples. Each guide uses one silent, looping H.264 file and one still image. The GIFs and combined preview are review copies outside the mobile asset graph. Red and orange indicate selected training targets and supporting muscles. They do not depict measured recruitment, exact anatomical boundaries or individual coaching advice.

## Movement references

| Example | Variation and review focus |
|---|---|
| [Bench press](https://www.strengthlog.com/bench-press/) | Flat bench, planted feet and bar travel. The loop begins after unracking and omits setup and safeties. |
| [Kettlebell swing](https://www.acefitness.org/continuing-education/certified/january-2025/8788/the-ace-do-it-better-series-the-two-handed-kettlebell-swing/) | Two hands, hip hinge, chest-height finish. Only the repeating portion is shown. |
| [Wall ball](https://www.crossfit.com/essentials/the-wall-ball/) | Squat, extension, release, target contact and catch. The target height is illustrative. |
| [Burpee](https://www.crossfit.com/essentials/the-burpee) | Hands down, hop back, chest and thighs down, hop forward, overhead jump and soft landing. |
| [Hip thrust](https://www.strengthlog.com/hip-thrust/) | Upper back supported with a single padded dumbbell, fixed feet and controlled extension. |

## Reproduction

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
