# Updating README screenshots

1. Open the app in a fresh tab and use the built-in fictional demo. Select English and a consistent theme.
2. Take a screenshot of the app, preferably around 1440 × 900 pixels, with browser tabs and desktop panels outside the image. Keep map attribution visible when showing the map.
3. Replace the matching PNG in `docs/images/`:

| File | View |
| --- | --- |
| `timeline-map1.png` | Flat map preview at the top of the README |
| `timeline-map.png` | Globe view under Interactive Map View |
| `statistics1.png`, `statistics2.png` | Travel statistics and charts |
| `trips.png` | Trips overview with minimum nights and home area controls |
| `places.png`, `place-points.png` | Place rankings and recorded points |
| `animate.png` | Animation preview with map, camera and export controls |

Keeping these filenames updates the existing README images automatically after you commit and push them. Aim for less than 1 MB per image when practical.

To add another image, save it in the same folder and add this to the root README:

```markdown
![A short description of what the screenshot shows](docs/images/your-screenshot.png)
```

Use paths relative to the README, and include the image file in the same commit. You can check the result in GitHub's **Preview** tab when editing the README. See [GitHub's image syntax](https://docs.github.com/en/get-started/writing-on-github/getting-started-with-writing-and-formatting-on-github/basic-writing-and-formatting-syntax#images).

## Mobile screenshots

Save the six iPhone JPEGs in `docs/images/mobile/` with these filenames. The README displays them in two rows of three.

| File | View |
| --- | --- |
| `mobile_map1.jpg` | Map |
| `mobile_map2.jpg` | Map details |
| `mobile_trips.jpg` | Trips |
| `mobile_places.jpg` | Places |
| `mobile_stats1.jpg` | Statistics overview |
| `mobile_animate.jpg` | Animation preview and video export |
