# Timeline Explorer

A Google Maps Timeline viewer for exploring your Google Location History on an interactive map. Import Timeline or Google Takeout JSON exports, view travel statistics, and merge exports locally in your browser.

[![Google Maps Timeline viewer showing some of my personal data across europe over the last 10 years](docs/images/timeline-map.png)](https://knukev.github.io/Timeline_explorer/)

<!-- To replace these screenshots, see docs/SCREENSHOTS.md. -->

## Get started

1. Open [Timeline Explorer](https://knukev.github.io/Timeline_explorer/) and try the fictional London–Paris–Amsterdam–Oslo–London journey. No installation or account is needed.
2. To explore your own history, open **Map → Choose file** and select a Google Timeline JSON export. Mobile Timeline exports and older Takeout files such as `Records.json` are supported. Unzip archived exports first.

Your file stays in browser memory and is never uploaded to GitHub. Refreshing the page clears it. The flat map requests tiles from OpenStreetMap for the area you view. The globe uses Natural Earth data bundled with the app.

## Explore your history

- **Map** shows routes for a day or date range. Dashed lines mark flights.
- **Trips** groups domestic and international journeys with at least two nights away. The default home radius is 25 km or 15 mi, depending on your distance units. A recorded return to the home area ends the trip. Use **Set home location** next to **Home area** to place a pin on the map. Choose **Entire history** or set an **Applies from** date. If you have moved, add a pin and start date for each home. Each pin applies until the next start date, and earlier dates use automatic home detection. Your choices are saved in your browser.
- **Places** ranks countries and cities by recorded days. Click tiles to show movement in the selected area. Places with fewer than 10 points are in a collapsible section at the bottom.
- **Statistics** shows monthly distance, a calendar coloured by distance, movement by time of day, recognised transport by distance or recorded travel time, and your most frequent routes between cities. **Under your own power** combines walking, running and cycling distance, compared with a lap around the Moon. These are estimates from recognised records; transport coverage is shown below the bars.

## Mobile layout

On smaller screens, the four tabs sit in a navigation bar at the bottom. In **Map**, tap **Show details** to open the date controls, route summary, and file import. Scroll for more details, or tap **Show map** to return to the map. In **Statistics**, **Year in motion** shows the year as twelve mini calendars. Tap a day with recorded data to open it on the map.

## Globe view

Open **Settings → Globe** to rotate a 3D view of the selected routes and flights. The globe draws your Timeline locally and uses simplified country outlines from Natural Earth. Open a city from **Places** to explore its points or heatmap on the flat map.

## Combine Timeline files

Click the **Merge** icon in settings, choose two Timeline JSON files, and download the combined file. The originals stay unchanged. Duplicate records are removed, missing data is filled from either file, and conflicting values are preserved. Open the downloaded JSON with **Map → Choose file**.

## Edit location points

Select a point on the map and click the trash icon to remove it. The map previews the updated points and routes. Open **Pending changes** to undo deletions, discard all changes, or **Apply changes & download** a corrected JSON file. The original file stays unchanged.

## Export routes and location points

Open **Settings → Export timeline**. Choose a date range or select all dates, then download KML for Google Earth, GPX for GPS apps, or GeoJSON for mapping tools. The export is created locally in your browser. Suspicious location points are excluded by default. If the selected dates contain any, select **Include suspicious location points** to include them.

Routes, flights, visited places, and other location points appear in separate folders in the KML file. Point markers appear without labels on the map.

## Animation
Use **Animate** to export a video of a selected date range with different viewing and export options.

## Run locally

Install **Node.js 24 with npm**, clone this repository or extract the ZIP, then run `npm ci` and `npm run dev` in the project folder. Open the local address printed in the terminal.


## Screenshots & Feature Highlights

Below are previews of the main views in Timeline Explorer:

### Interactive Map View

Filter travel history by custom date ranges, view location quality, and trace flight routes (dashed lines) alongside ground travel.
![Map view showing over 278,000 km of travel across the world in the last 10 years](docs/images/timeline-map1.png)

### Trip Detection

Automatically detects completed domestic and international trips with at least two nights away from home. Cards group journeys by country and display multi-stop itineraries.
![Trips overview showing international trips, countries and nights away](docs/images/trips.png)

### Places & Location Ranks

Countries, administrative areas and named places each count once per local calendar day with a matching record, including pass-through points. Select a card to see those points on the map. Filter areas by country and search for recorded area or place names.

![Places view showing country and city rankings by day](docs/images/places.png)

### Travel Statistics - Total Stats, Monthly Overview, Activity Calendar and Transport Stats

Visualize total recorded distance, monthly travel patterns, time-of-day activity levels, daily distance intensity across the calendar year, transport mode breakdowns with distance, human-powered travel distance compared against a lap around the Moon, and your most traveled routes.
![Statistics view showing total distance, monthly bar charts, and daily movement clock](docs/images/statistics1.png)
![Statistics breakdown with distance calendar, transport types, and human-powered distance comparison](docs/images/statistics2.png)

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
    <td width="33%"><img src="docs/images/mobile/mobile_stats2.jpg" width="100%" alt="Travel statistics and activity charts on iPhone"></td>
  </tr>
</table>


## Credits

Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright). Place names from [GeoNames](https://www.geonames.org/) (CC BY 4.0). Country outlines from Natural Earth via `world-atlas`. Low-zoom land cover from [Natural Earth I with Shaded Relief](https://www.naturalearthdata.com/downloads/50m-raster-data/50m-natural-earth-1/). [Roboto font license](public/fonts/OFL.txt).

