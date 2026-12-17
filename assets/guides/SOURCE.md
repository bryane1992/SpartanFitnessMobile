# Exercise guide sources

The [Free Exercise DB license notice](https://github.com/yuhonas/free-exercise-db#license--attribution) distinguishes the public domain JSON exercise data from the upstream images. Only the instructions are used from that reference. The legacy JPGs in this directory are excluded from the Expo archive and from the app.

The app uses two frames extracted from each corresponding GritOS movement video in `assets/demos`. Run `node scripts/extract-guide-stills.cjs` with FFmpeg to regenerate the pairs in `assets/positions`.

The push press instructions were written for GritOS using the [CrossFit Training Guide](https://library.crossfit.com/premium/pdf/CFJ_Seminars_TrainingGuide.pdf#page=48) as a reference. The source entry had photos only.
