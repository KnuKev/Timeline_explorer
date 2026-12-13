# Timeline Explorer

A Google Maps Timeline viewer for exploring your Google Location History on an interactive map. Import Timeline or Google Takeout JSON exports, view travel statistics, and merge exports locally in your browser.

[![Timeline Explorer showing recorded routes and flights on the globe](docs/images/timeline-map.png)](https://knukev.github.io/Timeline_explorer/)

<!-- To replace these screenshots, see docs/SCREENSHOTS.md. -->

## Get started

1. Open [Timeline Explorer](https://knukev.github.io/Timeline_explorer/) and try the fictional London–Paris–Amsterdam–Oslo–London journey. No installation or account is needed.
2. To explore your own history, open **Map → Choose file** and select a Google Timeline JSON export. Mobile Timeline exports and older Takeout files such as `Records.json` are supported. Unzip archived exports first.

Your file stays in browser memory and is never uploaded to GitHub. Refreshing the page clears it.

## Explore your history

- **Map** shows routes for a day or date range. Dashed lines mark flights. Switch to a globe view in **Settings**.
- **Trips** groups domestic and international journeys with a minimum of 1, 2 or 3 nights away (default: 2). The default home radius is 25 km or 15 mi, depending on your distance units. A recorded return to the home area ends the trip. Use **Set home location** next to **Home area** to place a pin on the map. Choose **Entire history** or set an **Applies from** date. If you have moved, add a pin and start date for each home. Each pin applies until the next start date, and earlier dates use automatic home detection. Your choices are saved in your browser.
- **Places** ranks countries and cities by recorded days. Click tiles to show movement in the selected area. Places with fewer than 10 points are in a collapsible section at the bottom.
- **Statistics** shows monthly distance, a calendar coloured by distance, movement by time of day, recognised transport by distance or recorded travel time, and your most frequent routes between cities. **Under your own power** combines walking, running and cycling distance, compared with a lap around the Moon. These are estimates from recognised records; transport coverage is shown below the bars.

## Mobile layout

On smaller screens, the tabs sit in a navigation bar at the bottom. In **Map**, tap **Show details** to open the date controls, route summary, and file import. Scroll for more details, or tap **Show map** to return to the map. In **Statistics**, **Year in motion** shows the year as twelve mini calendars. Tap a day with recorded data to open it on the map.

## Combine Timeline files

Click the **Merge** icon in settings, choose two Timeline JSON files, and download the combined file. The originals stay unchanged. Duplicate records are removed, missing data is filled from either file, and conflicting values are preserved. Open the downloaded JSON with **Map → Choose file**.

Files with a saved edit history retain their deletions and corrections when merged with a fresh export. New observations and metadata are still included. Ambiguous corrections are flagged for review rather than silently replacing conflicting data. Keep using the latest corrected JSON as your master file.

## Edit location points

Select a point on the map and click the trash icon to remove it. The map previews the updated points and routes. Open **Pending changes** to undo deletions, discard all changes, or **Apply changes & download** a corrected JSON file. The original file stays unchanged. Applied deletions are stored in the downloaded JSON so merging an older export cannot silently restore those exact observations.

To protect corrections made before edit history was introduced, compare a complete original export with its corrected version:

```sh
node --import ./scripts/register-typescript.mjs scripts/protect-timeline.mjs original.json corrected.json protected.json
```

The second file must be the corrected version of the first, not an unrelated or partial export: missing observations are treated as intentional removals. The command captures transport, position and time corrections, verifies that merging the original in either order preserves the corrected observations, and writes a new file without overwriting either source.

## Export routes and location points

Open **Settings → Export timeline**. Choose a date range or select all dates, then download KML for Google Earth, GPX for GPS apps, or GeoJSON for mapping tools. The export is created locally in your browser. Suspicious location points are excluded by default. If the selected dates contain any, select **Include suspicious location points** to include them.

Routes, flights, visited places, and other location points appear in separate folders in the KML file. Point markers appear without labels on the map.

## Animation

Use **Animate** to export a date range on a flat map or globe. Transport icons in the leading point are optional and off by default. Choose **Overview**, **Follow** or **Hard attach**. Custom camera windows use hours or days, with flight lookahead set to 3 hours by default. For mixed journeys, **Maximum flight share** adjusts the upper limit for flight playback time from 1–95% (15% by default). It applies to preview and export; short flights may use less, and the final two-second overview is separate.

Export at **720p** or **1080p**, with an estimated file size shown before export.

## Run locally

Install **Node.js 24 with npm**, clone this repository or extract the ZIP, then run `npm ci` and `npm run dev` in the project folder. Open the local address printed in the terminal.


## Screenshots & Feature Highlights

### Interactive Map View

Explore routes on the map or globe. Filter by date range; dashed lines mark flights.

![Map view showing recorded routes and flights](docs/images/timeline-map1.png)

### Trip Detection

Find domestic and international trips, grouped by country. On desktop, choose a minimum of 1, 2 or 3 nights away.

![Trips overview showing international trips, countries and nights away](docs/images/trips.png)

### Places & Location Ranks

Rank countries, areas and places by recorded days. Select a place to see its points or heatmap.

![Places view showing country rankings and counts for countries, areas and places](docs/images/places.png)
![Recorded location points within the Oslo municipality boundary](docs/images/place-points.png)

### Travel Statistics

See distance, movement patterns and transport statistics.

![Statistics view showing total distance, monthly bar charts, and daily movement clock](docs/images/statistics1.png)
![Statistics breakdown with distance calendar, transport types, and human-powered distance comparison](docs/images/statistics2.png)

### Animation

Animate routes on a flat map or globe, with adjustable camera and export options.

![Globe animation preview with Hard attach and camera window controls](docs/images/animate.png)

## Mobile screenshots

<table>
  <tr>
    <td width="33%"><img src="docs/images/mobile/mobile_map1.jpg" width="100%" alt="Timeline Explorer map on iPhone"></td>
    <td width="33%"><img src="docs/images/mobile/mobile_map2.jpg" width="100%" alt="Map details and date controls on iPhone"></td>
    <td width="33%"><img src="docs/images/mobile/mobile_trips.jpg" width="100%" alt="Trips overview on iPhone"></td>
  </tr>
  <tr>
    <td width="33%"><img src="docs/images/mobile/mobile_places.jpg" width="100%" alt="Places grid on iPhone"></td>
    <td width="33%"><img src="docs/images/mobile/mobile_stats1.jpg" width="100%" alt="Statistics overview on iPhone"></td>
    <td width="33%"><img src="docs/images/mobile/mobile_animate.jpg" width="100%" alt="Animation preview and video export on iPhone"></td>
  </tr>
</table>


## Credits

Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright). Globe and video maps from [OpenFreeMap](https://openfreemap.org/) / © [OpenMapTiles](https://openmaptiles.org/). Place names from [GeoNames](https://www.geonames.org/) (CC BY 4.0). Country outlines and coastline reference data from Natural Earth via `world-atlas`. Low-zoom land cover from [Natural Earth I with Shaded Relief](https://www.naturalearthdata.com/downloads/50m-raster-data/50m-natural-earth-1/). [Roboto font license](public/fonts/OFL.txt).


### Flights and reconstructed routes

Flight-classified points are excluded from visited countries and cities (and the areas and trip destinations derived from them). This uses flight metadata from the complete import, plus flights inferred by the map route classifier, so selecting a date range cannot turn an overflight into a visit. Independent recorded stays continuing after arrival still count. Ground pass-through observations continue to count without a minimum stay.

Reconstruction metadata is retained when importing corrected files. Reconstructed points have separate labels and counts. For files with reconstructed routes, **Flights and evidence** at the bottom of Statistics lists flights and their available route evidence for the selected period. Photo-supported reconstruction uses approximate geometry and synthetic intermediate times. GeoJSON exports retain this provenance. The merge preview separates recorded observations from reconstructed geometry and lists saved corrections before download.

Animation preparation runs in a cancellable worker, with a small cache for recent periods. Animation settings are saved locally; the flight-share slider shows both the chosen maximum and the actual share after timing limits. No Timeline contents are saved in browser settings.

For subsequent corrections to an already protected master, pass the previous protected master as the first argument to `protect-timeline.mjs`. This records successive corrections as a chain; also verify the result against the original export before replacing the master.
