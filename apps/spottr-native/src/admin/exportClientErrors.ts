import { File, Paths } from "expo-file-system";
import * as Sharing from "expo-sharing";
import type { ErrorEntry } from "@packages/app-core/diagnostics/report";
export async function exportClientErrors(
  rows: ErrorEntry[],
  current: () => boolean,
) {
  return exportFile(rows, current);
}
export async function exportReport(csv: string, current: () => boolean) {
  return exportFile([], current, csv);
}
async function exportFile(
  rows: ErrorEntry[],
  current: () => boolean,
  csv?: string,
) {
  if (!current()) return;
  const file = new File(
    Paths.cache,
    csv ? "spottr-" + Date.now() + ".csv" : `spottr-errors-${Date.now()}.json`,
  );
  try {
    file.write(
      csv ??
        JSON.stringify(
          { exportedAt: new Date().toISOString(), reports: rows },
          null,
          2,
        ),
    );
    if (!current()) return;
    if (!(await Sharing.isAvailableAsync())) throw Error("SHARING_UNAVAILABLE");
    if (!current()) return;
    await Sharing.shareAsync(file.uri, {
      mimeType: csv ? "text/csv" : "application/json",
      UTI: csv ? "public.comma-separated-values-text" : "public.json",
      dialogTitle: csv ? "SPOTTR" : "SPOTTR errors",
    });
  } finally {
    if (file.exists) file.delete();
  }
}
