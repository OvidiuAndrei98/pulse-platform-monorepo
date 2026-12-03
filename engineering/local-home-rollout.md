# Local Home

Next.js and React Native open the city-based Home by default. Deploy the additive API and database changes before releasing the clients in each environment. A request to `/api/v1/events?homeCity=Bucuresti` or `/api/v1/promotions/active?homeCity=Bucuresti` must succeed and include `X-Spottr-Home-City: Bucuresti`. The client checks this header to distinguish a scoped response from an older server that ignores the parameter. Check it through the same reverse proxy and browser origin as the client.

The Home header shows the greeting and tonight's count. The city still scopes the catalog and promotions. If location is unavailable, the initial city picker is above the content. Once a city is saved, the control to change it is at the bottom of Home.

Below the banner, the first preview combines live events and later events tonight, in that order. Its title follows the final eight cards. Upcoming excludes the cards in that preview, while its Discover destination includes the full future catalog. Both sections disappear when empty, use a static wide card for one event and reuse the horizontal carousel for multiple events. The four editable genres follow. Near you uses up to four events within 25 km and hides a fully repeated organic selection.

The city-scoped active-promotions request returns the full local candidate pool. Deploy the updated API binary to pick from more than ten local standard campaigns. This change uses the existing endpoint and schema. The unscoped Discover request retains its sample. On Home, attribution belongs to the individual paid insertion.

## Promotion commitments

Before enabling local delivery, the product owner should review the description shown when outstanding promotions were purchased. Both the local audience and the shorter previews change where a paid campaign can appear. Check committed inventory in the intended environment using a read-only connection.

```sql
SELECT c.placement, c.status, e.city AS venue_city,
       count(*) AS campaigns, max(c.ends_at) AS latest_end
FROM promotion_campaigns c
JOIN events e ON e.id = c.event_id
WHERE c.status IN ('active', 'scheduled', 'pending_payment')
  AND c.ends_at > CURRENT_TIMESTAMP
GROUP BY c.placement, c.status, e.city
ORDER BY c.placement, c.status, e.city;
```

Reconcile pending reservations against their actual payment and expiry. If sales promised global exposure, honor the purchased period on the previous Home or agree the change with the affected organizer before rollout. Coordinate the new sales description with the rollout, particularly while older mobile clients are still in circulation. Global banner capacity, prices and purchased dates continue to use the promotion service. No live campaign inventory was consulted for this implementation.

## Client release

1. Apply the migration and API in the intended test environment. Check a scoped catalog with multiple pages and the ordered account preference at `GET` and `PUT /api/v1/users/me/home-genres`. A new account starts with no persisted choice.
2. Verify the city context, eligible banner, saved genres and shortcuts using the normal Next and Expo builds.
3. Coordinate the two releases after the commercial review. A client rollback uses the previous release. Keep the additive schema and saved preferences for installed clients.

The usual `task dev:native` starts the configured Expo project on port 8081.

## Initial local Home verification on 3 December 2026

- Both clients implement local city selection, paginated catalog, paid or organic hero, ordered genres and Discover links that preserve the independent manual filters. The server scopes the catalog and promotion candidates before pagination and sampling.
- Against disposable PostgreSQL 18 and the Go API, the catalog test retrieved all 23 local results across two pages, and the promotion test excluded remote campaigns before selecting the local sample. With two authenticated test accounts, Expo saved four genres, Next read and reordered them, and Expo read the new order. Switching accounts kept the lists separate.
- The shared domain suite passed 266 tests. The Next suite passed 145. The Expo feature and related focused tests passed 29 cases, and its TypeScript check and web/iOS/Android bundle exports succeeded. Four date-ribbon regression cases also passed. The full native suite exposed an existing Friends parser/test mismatch over an optional undefined `friendRequestId`.
- Both clients were exercised in Chrome with fixture data for premium and organic banners, location fallback, editing genres, switching city and opening Discover. Screenshots are in `.dev/local-home-web/` and `.dev/local-home-evidence/expo/`. These runs do not establish physical-device gesture performance, OS-level GPS or screen-reader behavior.
- Next 16.4.3 compiled and generated 60 routes. One build stopped on a framework security advisory after that step. The final identical retry exited successfully with the advisory. Review the dependency separately before release.
- Checkout, ticket and promotion browser checks used test data. No live payment or production campaign audit was performed. After the staging API update, read-only requests for Bucuresti returned HTTP 200 and the expected city header on both the catalog and active promotions.

## Contextual carousel verification on 3 December 2026

The shared domain suite passed 273 tests. With 75 campaigns in isolated PostgreSQL, the Home endpoint returned all 23 eligible local candidates. Both clients were exercised in Chromium with the same fixture catalog, including static and overflowing layouts, paid attribution, delayed campaign responses, bookmark and detail return. The Expo JS bundles exported for web, iOS and Android. Native gestures and the installed iOS application require a physical-device check.

## Locality data

`packages/app-core/src/events/homeCityBoundaries.json` contains WGS84 municipal polygons for the seven supported Romanian venue cities. The source is the [geo-spatial.org 2025 administrative boundaries release, based on ANCPI data](https://www.geo-spatial.org/descarcare/date/administrative-boundaries/). Use the [simplified LAU polygons with Bucharest merged](https://services.geo-spatial.org/data/administrative_boundaries/lau/ro_admin_lau_simplified_bucharest_merged_polygon.geojson) on updates. Match each municipality by its SIRUTA identifier, preserve multipolygons and interior rings, and round coordinates to five decimal places. The app resolves the reported position on the device. Readings close to a simplified boundary can require a manual city choice.
