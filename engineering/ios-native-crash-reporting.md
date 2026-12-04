# iOS native crash reporting

## User choice and data

Profile → Support and legal → Share crash reports is off by default. It applies to the installed iOS app, on that device and API environment. It is not a tracking permission. Turning it off detaches the MetricKit subscriber, aborts in-flight delivery where possible, and removes that environment's local inbox. It does not recall anonymous reports already accepted by the API. Android, Expo Go and browsers do not collect native crash reports through this module. The existing JavaScript diagnostics are unchanged.

The app only accepts MetricKit crash windows wholly after the current opt-in. The timestamp is the end of the reporting window, not a more precise crash time than the OS provides. The payload includes a random report ID, app/build and iOS versions, signal/exception type, and at most 12 binary UUID/relative text offsets. No absolute address, account or device ID, exception text, symbols, URL, file path, raw `.ips`, or application content is transmitted. The local queue expires after seven days and is excluded from backup. Only the API acknowledges reports; the existing admin-only read endpoint and 30-day server retention apply.

## Rollout and physical QA

1. Deploy the diagnostics API and updated admin clients first. No database migration or generated client change is needed. The hand-authored `Report`/`ErrorReport` contract accepts the optional summary in the existing JSON document. Old clients continue to report as before. If a new device hits an older API and gets a 400, it retains the pending report with backoff.
2. On the Mac, sync the complete checkout, including all files under `apps/spottr-native/modules/spottr-native-crashes/ios`. Use `pnpm --filter @apps/spottr-native run prebuild:ios` or refresh Pods in the existing iOS project, then build in Xcode. A JavaScript reload cannot add this module.
3. Use a disposable environment. Verify sharing starts disabled after a fresh install and remains off after a restart. Opt in on a physical iPhone, then reproduce an actual crash on a test build, without attaching the debugger for that reproduction. Relaunch and allow time for iOS to deliver its diagnostic and for the app to upload it. Check Admin → Application errors → iOS for Native crash, build, signal, and technical frames. Keep the corresponding Xcode archive/dSYM for symbolication. Check offline/relaunch delivery and verify revocation clears an unsent report and stays off after restart.
4. Review the current privacy notice and App Store Connect Crash Data selection before publication. [Apple App Privacy Details](https://developer.apple.com/app-store/app-privacy-details/)

MetricKit determines which crashes it delivers. This is not a promise of coverage for every force-quit, termination or pre-install crash. [Apple MetricKit](https://developer.apple.com/documentation/MetricKit)
