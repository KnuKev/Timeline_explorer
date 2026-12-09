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

## Export routes and location points

Open **Settings → Export timeline**. Choose a date range or select all dates, then download KML for Google Earth, GPX for GPS apps, or GeoJSON for mapping tools. The export is created locally in your browser. Suspicious location points are excluded by default. If the selected dates contain any, select **Include suspicious location points** to include them.

Routes, flights, visited places, and other location points appear in separate folders in the KML file. Point markers appear without labels on the map.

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

Administrative areas use polygon boundaries for 201 countries and territories. The default view combines all recorded countries with available boundaries. geoBoundaries ADM2 is used where available, with ADM1 as a regional fallback. Norway and France retain their more detailed municipality/commune datasets. A coverage count appears when any recorded countries lack boundary data. Named places are approximate GeoNames matches within 5 km in the same country. Known neighbourhood entries are excluded to avoid counting them alongside the parent city.

Boundary files are served with the app and matched locally against your Timeline data. They represent the published boundaries, which can differ from historical boundaries. Sources are [Kartverket](https://www.kartverket.no/api-og-data/grensedata) (CC BY 4.0, Norwegian municipalities), [Etalab / IGN](https://www.data.gouv.fr/datasets/contours-administratifs) (Licence Ouverte 2.0, 2026 communes, 100 m) and [geoBoundaries / U.S. Census Bureau](https://www.geoboundaries.org/api/current/gbOpen/USA/ADM2/) (public domain, 2018 counties, simplified). The packed files retain names, IDs and geometry, with coordinates rounded to five decimal places for geoBoundaries files. Unnamed source features are excluded. Per-country sources, licences, years and administrative levels are listed in [the source manifest](public/areas/sources.json), also linked in the app. Boundary files are loaded only for recorded countries, and available results remain visible if another country fails to load. Run `python3 scripts/build-global-areas.py` to download and repack geoBoundaries data. Use `scripts/build-administrative-areas.py` to repack the preserved Norwegian, French and US source downloads.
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


## Local video export

Animate is marked WORK IN PROGRESS and exports silent 720p or 1080p video at 30 fps, rendered frame by frame with WebCodecs through Mediabunny. H.264/MP4 is preferred after a browser capability check; VP9/VP8 WebM is the fallback. The resolution is selected in the export dialog. 1080p renders a sharper map and overlays while preserving the 720p framing and relative text size. Map style and zoom can differ slightly from the interactive preview. The selected length includes the final two-second overview. Rendering stays on the device, can be cancelled, and the result is downloaded explicitly. There is no server upload. Keep the tab open; encoding time depends on the device. Long exports are held in memory (roughly 60 MB for two minutes at 720p / 4 Mbps or 135 MB at 1080p / 9 Mbps, plus rendering overhead).

Exports use **OpenFreeMap Liberty** (or Dark for dark mode) through MapLibre by default, including roads, buildings and place labels. No registration or API key is needed. The style differs from the Leaflet preview, but uses detailed OpenStreetMap data. Each frame waits for the visible map and labels to finish loading; map failures stop the export instead of saving empty frames. MapLibre's actual centre and scale are used for the route overlay, including near the poles. Required OpenFreeMap, OpenMapTiles and OpenStreetMap credits remain visible. The video is encoded locally; the map provider sees requested areas but never receives the timeline file. An internet connection and WebGL are required. No tile archive or area prefetch is created. The public `tile.openstreetmap.org` raster server is not used for automated exports. See [OpenFreeMap](https://openfreemap.org/) and its [integration guide](https://openfreemap.org/quick_start/).

To override the default background, configure a raster tile service whose licence permits video rendering, and which allows cross-origin image requests. Set these build-time variables in `.env.local`, then restart/rebuild:

```dotenv
VITE_VIDEO_TILE_URL=https://your-export-provider.example/{z}/{x}/{y}.png
VITE_VIDEO_TILE_ATTRIBUTION="© Your provider · © OpenStreetMap contributors"
```

The URL must use XYZ Web Mercator tiles; zoom levels 0–16 are requested. Attribution is always included in the exported image, independently of the title and distance toggles. The configured provider is offered in the export dialog. Map images are fetched on demand with at most four concurrent requests, a bounded memory cache, cancellation and timeouts; a missing tile fails the export rather than producing a video with holes. The provider receives tile requests (and thus the viewed areas), but never the timeline file. Browser-visible keys in this URL are public and should be origin restricted by the provider. Do not put secret credentials here. See the [OSM tile usage policy](https://operations.osmfoundation.org/policies/tiles/) before choosing an endpoint.

## Credits

Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright). Place names from [GeoNames](https://www.geonames.org/) (CC BY 4.0). Country outlines from Natural Earth via `world-atlas`. Low-zoom land cover from [Natural Earth I with Shaded Relief](https://www.naturalearthdata.com/downloads/50m-raster-data/50m-natural-earth-1/). [Roboto font license](public/fonts/OFL.txt).

