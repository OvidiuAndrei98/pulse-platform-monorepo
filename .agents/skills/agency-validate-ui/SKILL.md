---
name: agency-validate-ui
description: Verify changed website or application behavior in a real browser, including relevant responsive, accessibility, and failure states, and report repeatable evidence.
---

# Verify UI behavior

Read [project profile](../../../engineering/project-profile.md) and [UI verification](../../../engineering/ui-verification.md). Identify the actual acceptance journey, correct local server, test identity, and disposable fixture needs.

Run the relevant existing baseline when available, then exercise the changed journey with assertions on visible results. For substantial interaction changes, extend the existing browser suite. For small content or visual changes, use proportionate rendered inspection. Do not install a new test framework merely to claim a test run.

Check the states and viewports relevant to the change, plus relevant console/network failures. Confirm persistence or backend effects when these are part of acceptance. State where responses were mocked or required host/login contexts were unavailable.

Report the scenario, result, test or manual steps, evidence paths, and unchecked states. Keep private raw artifacts local and sanitize shared evidence.
