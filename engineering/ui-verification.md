# UI verification

For Organizer Studio, check the phone, tablet and desktop layouts in both Next.js and React Native. Share the behavior across sizes. Reuse a phone component on tablet or desktop only when its visual design is identical at those sizes.

Use the actual local URL, startup command, fixtures, and browser tooling from [project profile](project-profile.md). Verify the server belongs to this checkout and the test identity has the intended role. Use disposable data and register cleanup.

Run an existing relevant smoke baseline before the changed flow when available. A sign-in screen alone does not prove authenticated behavior or restricted-role access.

Exercise the acceptance behavior with assertions on visible outcomes. Prefer existing test fixtures and role/label locators. Add or extend a repeatable browser test for meaningful interaction changes when tooling exists. For a small visual/content change, rendered inspection with an appropriate screenshot may suffice. If tooling is absent, report manual evidence or the gap rather than claiming an automated run.

Choose applicable cases: populated/empty/loading/error states; insufficient permissions; save twice; validation, cancel, retry; navigation, reload and deep link; mobile/desktop layout; keyboard operation, labels and focus. Inspect relevant console errors and failed first-party requests. For public pages, verify changed headings, metadata, links, forms and media behavior as relevant to acceptance.

If the feature lives in an embedded host or requires third-party login, test that context or mark it unverified. Mocked network responses prove UI behavior against those fixtures, not backend correctness.

Report the scenario, viewport/context, result, evidence paths, and untested states. Traces, screenshots, and network logs can contain private data; keep raw artifacts local and share sanitized excerpts only.
