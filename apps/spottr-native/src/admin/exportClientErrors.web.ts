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
  const url = URL.createObjectURL(
    new Blob(
      [
        csv ??
          JSON.stringify(
            { exportedAt: new Date().toISOString(), reports: rows },
            null,
            2,
          ),
      ],
      { type: csv ? "text/csv" : "application/json" },
    ),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = csv ? "spottr.csv" : "spottr-errors.json";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
