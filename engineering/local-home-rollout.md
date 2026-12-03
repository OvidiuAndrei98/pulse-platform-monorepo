# Local Home

The local Home is an opt-in build for Next.js and Expo. Deploy the additive API and database changes before enabling either client. A request to `/api/v1/events?homeCity=Bucuresti` or `/api/v1/promotions/active?homeCity=Bucuresti` must succeed and include `X-Spottr-Home-City: Bucuresti`. The client checks this header to distinguish a scoped response from an older server that ignores the parameter. Check it through the same reverse proxy and browser origin as the client.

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

## Activation and rollback

1. Apply the migration and API in the intended test environment. Check a scoped catalog with multiple pages and the ordered account preference at `GET` and `PUT /api/v1/users/me/home-genres`. A new account starts with no persisted choice.
2. Set `NEXT_PUBLIC_LOCAL_HOME=true` before building Next and `EXPO_PUBLIC_LOCAL_HOME=true` before generating the Expo JavaScript bundle. In local development, set each variable in the shell that starts that client. Restart its bundler when changing it. Verify the city context, eligible banner, saved genres and shortcuts in each client.
3. Coordinate the two releases after the commercial review. Restore the prior composition by disabling the flags and rebuilding or distributing the corresponding clients. Keep the additive schema and saved preferences. Older installed clients continue to use the existing unscoped API.

The usual `task dev:native` starts the configured Expo project on port 8081. The release settings belong to the client configuration and can be set once for the target environment. Users do not choose a Home version in the app.

## Verification on 3 December 2026

- Both clients implement local city selection, paginated catalog, paid or organic hero, ordered genres and Discover links that preserve the independent manual filters. The server scopes the catalog and promotion candidates before pagination and sampling.
- Against disposable PostgreSQL 18 and the Go API, the catalog test retrieved all 23 local results across two pages, and the promotion test excluded remote campaigns before selecting the local sample. With two authenticated test accounts, Expo saved four genres, Next read and reordered them, and Expo read the new order. Switching accounts kept the lists separate.
- The shared domain suite passed 266 tests. The Next suite passed 145. The Expo feature and related focused tests passed 29 cases, and its TypeScript check and web/iOS/Android bundle exports succeeded. Four date-ribbon regression cases also passed. The full native suite exposed an existing Friends parser/test mismatch over an optional undefined `friendRequestId`.
- Both clients were exercised in Chrome with fixture data for premium and organic banners, location fallback, editing genres, switching city and opening Discover. Screenshots are in `.dev/local-home-web/` and `.dev/local-home-evidence/expo/`. These runs do not establish physical-device gesture performance, OS-level GPS or screen-reader behavior.
- Next 16.4.3 compiled and generated 60 routes. One build stopped on a framework security advisory after that step. The final identical retry exited successfully with the advisory. Review the dependency separately before release.
- Checkout, ticket and promotion browser checks used test data. No live payment or production campaign audit was performed. Read-only requests to the configured staging API returned HTTP 200 on both catalog and active promotions, but neither advertised city scoping. No deployment or migration was run on staging or production.

## Locality data

`packages/app-core/src/events/homeCityBoundaries.json` contains WGS84 municipal polygons for the seven supported Romanian venue cities. The source is the [geo-spatial.org 2025 administrative boundaries release, based on ANCPI data](https://www.geo-spatial.org/descarcare/date/administrative-boundaries/). Use the [simplified LAU polygons with Bucharest merged](https://services.geo-spatial.org/data/administrative_boundaries/lau/ro_admin_lau_simplified_bucharest_merged_polygon.geojson) on updates. Match each municipality by its SIRUTA identifier, preserve multipolygons and interior rings, and round coordinates to five decimal places. The app resolves the reported position on the device. Readings close to a simplified boundary can require a manual city choice.
