// Original GritOS loops, stored locally so the guide works offline.
import { libraryLoops } from './libraryLoops';

export const animatedGuides = {
  ...libraryLoops,
  bench_press: {
    video: require('../../assets/demos/bench_press.mp4'),
    still: require('../../assets/demos/bench_press.jpg'),
    description: 'Barbell bench press. The chest is red. Triceps and front shoulders are orange.',
    targets: ['Chest'],
    secondary: ['Triceps', 'Front shoulders'],
    instructions: [
      'Use a spotter or correctly positioned safeties. Plant your feet and keep your shoulders and hips on the bench.',
      'Grip just beyond shoulder width with thumbs around the bar. Start above your shoulders.',
      'Lower the bar toward your chest with your wrists above your elbows. Avoid bouncing.',
      'Press up and slightly back until your arms are extended.',
    ],
  },
  kb_swings: {
    video: require('../../assets/demos/kb_swings.mp4'),
    still: require('../../assets/demos/kb_swings.jpg'),
    description: 'Two-handed chest-height swing. Glutes and hamstrings are red. Quads are orange.',
    targets: ['Glutes', 'Hamstrings'],
    secondary: ['Quadriceps'],
    instructions: [
      'Start with the kettlebell in front of you. Hinge at the hips, soften your knees and take the handle in both hands.',
      'Hike the bell high between your thighs with a neutral spine.',
      'Drive your hips forward to stand tall. Let the bell float to chest height without pulling with your arms.',
      'Wait for the bell to return toward your hips before hinging again.',
    ],
  },
  wall_balls: {
    video: require('../../assets/demos/wall_balls.mp4'),
    still: require('../../assets/demos/wall_balls.jpg'),
    description: 'Medicine-ball squat, throw and catch. Quads and glutes are red. Shoulders are orange.',
    targets: ['Quadriceps', 'Glutes'],
    secondary: ['Shoulders'],
    instructions: [
      'Face a suitable wall target. Hold the medicine ball near your chest with both hands.',
      'Squat with your heels down and your knees tracking over your toes.',
      'Extend your legs and hips, then reach up to throw the ball at the target.',
      'Receive the ball with both hands and absorb it into the next squat.',
    ],
  },
  burpees: {
    video: require('../../assets/demos/burpees.mp4'),
    still: require('../../assets/demos/burpees.jpg'),
    description: 'Chest-to-floor burpee with a jump. Quads and glutes are red. Chest, shoulders and arms are orange.',
    targets: ['Quadriceps', 'Glutes'],
    secondary: ['Chest', 'Shoulders', 'Triceps'],
    instructions: [
      'Bend at the hips and knees to place your palms on the floor.',
      'Hop your feet back together and lower your chest and thighs to the floor under control.',
      'Press through your palms and hop your feet forward.',
      'Stand into a jump with arms overhead. Land softly with bent knees.',
    ],
  },
  db_hip_thrust: {
    video: require('../../assets/demos/db_hip_thrust.mp4'),
    still: require('../../assets/demos/db_hip_thrust.jpg'),
    description: 'Side view of a dumbbell hip thrust with the glutes highlighted in red. The upper back stays supported and both feet stay planted.',
    targets: ['Glutes'],
    secondary: ['Hamstrings'],
    instructions: [
      'Rest your upper back against a stable bench. Bend your knees and plant both feet about hip-width apart.',
      'Use both hands to steady a padded dumbbell across your hips.',
      'Lift your hips until your shoulders, hips and knees line up. Keep your ribs down and avoid arching your lower back.',
      'Lower your hips under control while keeping your feet in place.',
    ],
  },
};
