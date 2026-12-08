# Known limitations

[← Back to README](../README.md)

- **Last-sync-wins conflicts.** There is no field-level merge for simultaneous edits. It is built for personal use across your own devices and small shared trips.
- **Email/password accounts have no email verification or password reset.** Google sign-in uses Google's verified email. Password registration is plain email + password with no SMTP dependency.
- **One identity per provider; no disconnect UI yet.** An account can connect one Google identity. Removing that connection from Settings is not available yet.
- **Trip invitations are in-app only.** No email is sent; the invited person must already have an account and open their Trips page.
- **Public links are unlisted, not password-protected.** Anyone with the URL can view the itinerary. Revoke the link when you no longer want it shared. Public links do not include the **Where you’ll be** city-date card or travel-day labels.
- **Live city suggestions need a connection.** The destination field always accepts typed cities, but suggestions are fetched through the server from [Open-Meteo](https://open-meteo.com/) and are unavailable offline.
- **Weather has a 15-day forecast horizon.** Dates beyond that use a five-year climate average and are clearly labeled as typical weather, not a forecast. Weather is requested in ranges of up to 60 days.
- **Multi-city day weather follows plan locations first.** A day shows the cities used by that day’s plans, then falls back to the city date for that day. Days with no plan locations and no city dates show a short nudge when the trip has multiple destinations.
- **Plans without a trip location show no weather.** The free-text address is not used to guess a city. Single-destination trips and days inside a city date range still show that city’s weather.
- **Weather needs a connection to refresh.** The last successful response is cached and shown offline with its update time. Public share pages do not show weather; packing lists use weather only for item suggestions.
- **Weather data comes from Open-Meteo.** Forecasts and climate averages are best-effort, not official alerts or guarantees.
- **Owners manage the trip shell.** Only the owner can rename/redate a trip, change its destinations, manage members, or delete it. Accepted members can edit the itinerary and the rough city dates in **Where you’ll be**.
- **Cross-day dragging is for single-day plans in the trip view.** Multi-day plans keep their duration and must be moved by editing their dates; the calendar month grid is not a drop target yet.
- **City dates are optional and soft.** Multi-city trips can be saved without dates; days outside a city’s range are allowed, and plans assigned to another city are flagged rather than blocked.
- **Ideas hold no files and are not dragged onto days.** An idea carries a name, type, place, link, and notes; photos and PDFs attach to a plan once the idea has a day. Promoting an idea is a tap that opens the plan editor, not a drag.
- **Area grouping needs pinned places.** Place search runs through the server and needs a connection. A typed address without a selected search result stays as text and cannot be grouped by proximity. Pinned coordinates are cached and work offline afterwards.
- **Place search uses Photon and OpenStreetMap.** The default server points at the public Photon instance; self-hosters can set `PLACE_SEARCH_URL` to their own endpoint. Queries include the typed place and, when available, the city coordinates used as a search bias.
- **Map tiles need a connection.** The planning map loads raster tiles directly from OpenStreetMap, so the tile provider sees the user’s IP and the map area being viewed. Areas, drafts, and day lists still work offline; only the basemap is missing.
- **Auto-draft is a planning heuristic.** It uses straight-line walking distances, city dates, existing plan load, and a simple pace cap. It does not know opening hours, real travel times, or reservations, so review the ghost plans before applying them.
- **Theme settings are per browser.** They do not sync between devices or accounts.
- **Guest data is local to one browser.** Use backup/restore or import into an account to move it.
- **Signing out clears the offline account cache.** Sync first if changes have not gone up.
- **Attachments live in PostgreSQL.** Convenient for backups, but large ticket libraries increase database size.
- **Single-host deployment.** The web app and API are designed to share an origin and live at the domain root.
- **English interface.** Dates and times use native browser inputs.
