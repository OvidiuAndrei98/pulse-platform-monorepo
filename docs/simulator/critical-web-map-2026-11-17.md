# Critical browser errors: map reproduction, 17 November 2026

The five historical web reports on Explore, FriendsHome and Home contain no
exception message or usable stack frames. Their individual causes cannot be
recovered conclusively from those sanitized records. This investigation found
and fixed a reproducible source with the same report signature.

## Demonstrated cause

- Opening the map in Expo's optimized web preview produced the browser error
  `ResizeObserver loop completed with undelivered notifications.` repeatedly.
  The captured ErrorEvent had no exception object and line/column zero. That
  becomes an unknown Error without stack frames in the existing reporter.
- Before the map was opened, tab changes produced no global errors. Afterward,
  errors continued while Home and Friends were visible because Discover retains
  its map renderer. The saved baseline capture contains 481 such events.
- The optimized preview did not load either imported map stylesheet. The map
  root was position:static and its canvas expanded the host beyond 5,000px in
  an 844px screen. The custom synchronous ResizeObserver called map.resize()
  during observer delivery, while MapLibre already observed the container.
- Removing only the duplicate observer stopped ErrorEvents but left the growing
  layout. Both stylesheet delivery and observer ownership needed correction.

## Changes

- Generate a local stylesheet from the pinned MapLibre package and the existing
  shared Spottr map styles, alongside the existing local worker. No CDN or new
  visual design is involved.
- Wait for that stylesheet before mounting the React Native Web canvas. Share
  the successful load across retained scenes; failed loads can be retried, and
  a disposed scene cannot mount after an asynchronous stylesheet completion.
- Let MapLibre own resize observation. Subscribe to its resize event to update
  the selected point instead of registering a competing observer.
- Add global ErrorEvent and bounded-canvas assertions to the existing browser
  map regression test. The usual console/exception listeners missed these
  ResizeObserver ErrorEvents.

## Verification actually executed

- Real RN Web app on agent port 8083 and isolated API/PostgreSQL on 8098/55438:
  login, all five tabs, map, repeated Home/Friends/Explore changes at five
  viewport sizes, and three group-entry/Back cycles. No API interception.
  Zero global errors and zero console errors. Map and canvas stayed aligned;
  the 390x844 viewport retained a 390x844 map.
- Repeated that test while intentionally delaying the stylesheet. No canvas
  was created before its styles loaded; the complete sequence still passed.
- Fresh production web export into a separate artifacts directory, then the
  existing browser-map.cjs test using declared fixture API responses: cluster
  expansion, pin/card synchronization, keyboard access, swipe safety, event
  sheet/return, zoom, retained map/list lifecycle, mobile/desktop resizing,
  and global ErrorEvent assertions all passed.
- TypeScript checks passed for spottr-native and browser-core.
- Nineteen diagnostics/simulator-diagnostics tests passed. Their first sandboxed
  invocation failed before test execution at Node userInfo; the unrestricted
  local rerun passed.

The diagnostic correction does not prove all five historical reports had this
cause, and it does not resolve the two separate historical HTTP 503 reports.
No iPhone crash or iOS hardware behavior was reproduced in this browser pass.
No production server, user Expo session, navbar or Discover Search animation
was changed. Agent QA traffic and servers were separate from the user's run.
