# The Empty Place

A horror story for the browser, made for day 23, "Seasonal Thing", of
[Advent of AI Slop](https://advent-of-slop.quesma.com).

**Play it: https://bkotrys.github.io/advent-of-slop-23-seasonal-thing/**

At a Polish Christmas Eve supper one extra place is laid for an unexpected guest. It is the night before, there is a
snowstorm outside, and somebody knocks.

- There is no menu. You stand in the room with a candle. Click once to look around with the mouse, Esc gives the mouse
  back. Walk with W A S D. Point at the front door, the mirror or the barn hatch and click, or walk up to it.
- On a phone, drag or turn the phone to look around, and tap to go.
- Each path brings one guest to the table. After all three, supper begins, and then the house has a wish for you.
- Sound is on. Most browsers keep a page silent until the first click or key, and the page tells you when that is so.
  M, or the button in the corner, mutes it. Use headphones.

It is loud and dark, with sudden screams, faces close up and flickering light.

The mirror asks for the camera, so that you can see yourself in it. The picture is used inside the page only: it is
not recorded and not sent anywhere. Without a camera the mirror shows the room without you.

## Sources

- Wood, plaster, linen and snow surfaces, the furniture, the tableware, the mirror frame, the lantern, the stove and
  the rat: scans and models from [Poly Haven](https://polyhaven.com), [CC0](https://polyhaven.com/license):
  [old_wooden_floor_01](https://polyhaven.com/a/old_wooden_floor_01),
  [raw_plank_wall](https://polyhaven.com/a/raw_plank_wall),
  [clay_plaster](https://polyhaven.com/a/clay_plaster),
  [weathered_planks](https://polyhaven.com/a/weathered_planks),
  [rough_linen](https://polyhaven.com/a/rough_linen),
  [snow_02](https://polyhaven.com/a/snow_02),
  [painted_wooden_chair_01](https://polyhaven.com/a/painted_wooden_chair_01),
  [painted_wooden_cabinet](https://polyhaven.com/a/painted_wooden_cabinet),
  [ornate_mirror_01](https://polyhaven.com/a/ornate_mirror_01),
  [vintage_grandfather_clock_01](https://polyhaven.com/a/vintage_grandfather_clock_01),
  [hanging_picture_frame_01](https://polyhaven.com/a/hanging_picture_frame_01),
  [barrel_stove](https://polyhaven.com/a/barrel_stove),
  [wooden_lantern_01](https://polyhaven.com/a/wooden_lantern_01),
  [carved_wooden_plate](https://polyhaven.com/a/carved_wooden_plate),
  [wooden_bowl_01](https://polyhaven.com/a/wooden_bowl_01),
  [wooden_spoon](https://polyhaven.com/a/wooden_spoon),
  [jug_01](https://polyhaven.com/a/jug_01),
  [wooden_bucket_01](https://polyhaven.com/a/wooden_bucket_01),
  [street_rat](https://polyhaven.com/a/street_rat).
- The carol: [Lulajże, Jezuniu](https://pl.wikipedia.org/wiki/Lulaj%C5%BCe,_Jezuniu), traditional, played from the
  notes on Polish Wikipedia.
- Finding the person in the camera picture:
  [MediaPipe selfie segmentation](https://ai.google.dev/edge/mediapipe/solutions/vision/image_segmenter).
- Drawing: [three.js](https://threejs.org).

The guests, the cattle, the hand and every sound, the voices too, are made by the code in `src/` and `bake/`.

## How it was made

Model: Claude Opus 5.6. Agent: Claude Code. Tokens: about 570,000 written and 1.7 million read, plus 42 million read from cache.

## Commands

```sh
pnpm install
pnpm dev      # http://localhost:5173/
pnpm build    # typecheck and build to dist/
pnpm bake     # makes the shapes and the sounds in public/a again; needs ffmpeg
```
