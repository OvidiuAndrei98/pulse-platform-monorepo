import { AccentPressable } from "../ui/AccentPressable";
import React, { useState } from "react";
import { Pressable, View } from "react-native";
import { useInfiniteQuery } from "@tanstack/react-query";
import { useAuth, accountApi } from "../auth/AuthProvider";
import { usePreferences } from "../usePreferences";
import { Text } from "../ui/Text";
import {FormInput} from "../ui/FormInput";
import { Button, Feedback, Loading } from "../ui/common";
import { parseErrorPage } from "@packages/app-core/diagnostics/report";
import { exportClientErrors } from "./exportClientErrors";
import {
  diagnosticTitle,
  diagnosticFailure,
  diagnosticStack,
  groupDiagnosticReports,
} from "@packages/app-core/diagnostics/presentation";
import { diagnosticsEnabled } from "../diagnostics/runtime";

export function ClientErrorsPanel({
  initiallyOpen = false,
}: {
  initiallyOpen?: boolean;
}) {
  const { user, controller } = useAuth("account"),
    { language } = usePreferences(),
    ro = language === "ro";
  const [open, setOpen] = useState(initiallyOpen),
    [platform, setPlatform] = useState(""),
    [version,versionFilter]=useState(""),[days,period]=useState(30),[detail, setDetail] = useState(""),
    [exporting, setExporting] = useState(false),
    [exportFailed, setExportFailed] = useState(false);
  const allowed = user?.role === "admin";
  const query = useInfiniteQuery({
    queryKey: ["client-errors", user?.id, platform],
    enabled: allowed && open,
    initialPageParam: "",
    retry: false,
    queryFn: async ({ pageParam, signal }) =>
      parseErrorPage(
        await accountApi(
          "/admin/client-errors?" +
            new URLSearchParams({ platform, cursor: pageParam }),
          { signal },
        ),
      ),
    getNextPageParam: (page) => page.nextCursor || undefined,
  });
  if (!allowed) return null;
  const rows=(query.data?.pages.flatMap(page=>page.items)??[]).filter(row=>(!version||row.appVersion===version.trim())&&Date.parse(row.receivedAt)>=Date.now()-days*86400000);
  const download = async () => {
    if (exporting) return;
    const token = controller.getToken();
    setExporting(true);
    setExportFailed(false);
    try {
      await accountApi("/admin/inspect",{method:"POST",token,body:{view:"errors",scope:"export"}});
      await exportClientErrors(
        rows,
        () =>
          controller.getToken() === token &&
          controller.getSnapshot().user?.role === "admin",
      );
    } catch {
      if (controller.getToken() === token) setExportFailed(true);
    } finally {
      setExporting(false);
    }
  };
  return (
    <View style={{ gap: 14 }} testID="client-errors-panel">
      <Button
        title={ro ? "Erori aplicație" : "Application errors"}
        secondary
        onPress={() => setOpen(!open)}
      />
      {open && (
        <>
          <Text style={{ color: "#aaa", fontSize: 12 }}>
            {ro
              ? "Rapoarte tehnice din ultimele 30 de zile. Mesajele brute și datele personale sunt excluse."
              : "Technical reports from the last 30 days. Raw messages and personal data are excluded."}
          </Text>
          <FormInput accessibilityLabel={ro?"Versiune":"Version"} value={version} onChangeText={versionFilter} placeholder={ro?"Versiune exactă":"Exact version"}/><Text style={{color:"#aaa"}}>{ro?"Filtre și export pentru rapoartele încărcate":"Filters and export apply to loaded reports"}</Text><View style={{flexDirection:"row",gap:10}}>{[1,7,30].map(n=><Pressable accessibilityRole="button" style={{minHeight:48,padding:12}} key={n} onPress={()=>period(n)}><Text style={{color:"white"}}>{days===n?"✓ ":""}{n}{ro?" z":" d"}</Text></Pressable>)}</View>
          {!diagnosticsEnabled && (
            <Text style={{ color: "#aaa", fontSize: 12 }}>
              {ro
                ? "Raportarea JavaScript este oprită în acest build. Lista arată în continuare rapoartele primite."
                : "JavaScript reporting is disabled in this build. Received reports still appear here."}
            </Text>
          )}
          <View style={{ flexDirection: "row", gap: 10, flexWrap: "wrap" }}>
            {["", "ios", "android", "web"].map((value) => (
              <AccentPressable
                fallback={Pressable}
                key={value}
                accessibilityRole="button"
                onPress={() => {
                  setPlatform(value);
                  setDetail("");
                }}
                style={{
                  padding: 10,
                  borderRadius: 20,
                  backgroundColor: platform === value ? "#ff0044" : "#161616",
                }}
              >
                <Text style={{ color: "white", fontSize: 12 }}>
                  {value || (ro ? "Toate" : "All")}
                </Text>
              </AccentPressable>
            ))}
          </View>
          <Button
            title={ro ? "Actualizează" : "Refresh"}
            secondary
            disabled={query.isFetching}
            onPress={() => void query.refetch()}
          />
          {query.isPending ? (
            <Loading />
          ) : query.isError ? (
            <Feedback
              title={
                ro
                  ? "Rapoartele nu au putut fi încărcate."
                  : "Reports could not be loaded."
              }
              retry={() => void query.refetch()}
            />
          ) : rows.length === 0 ? (
            <Text style={{ color: "#aaa" }}>
              {ro ? "Nicio eroare raportată." : "No reported errors."}
            </Text>
          ) : (
            groupDiagnosticReports(rows).map(({ report: row, count }) => (
              <View
                key={row.id}
                style={{
                  padding: 14,
                  gap: 8,
                  borderRadius: 16,
                  backgroundColor: "#141014",
                }}
              >
                {!!row.simulation && (
                  <Text style={{ color: "#aaa", fontSize: 12 }}>
                    {ro ? "Simulator de test" : "Test simulator"} ·{" "}
                    {row.simulation.scenario} · {row.simulation.step} ·{" "}
                    {row.simulation.runId}
                  </Text>
                )}
                <Text style={{ color: "white", fontWeight: "700" }}>
                  {diagnosticTitle(row, ro)}
                </Text>
                {!!row.failure && (
                  <Text style={{ color: "#aaa", fontSize: 12 }}>
                    {diagnosticFailure(row, ro)}
                  </Text>
                )}
                {!!row.errorCode && (
                  <Text style={{ color: "#aaa", fontSize: 12 }}>
                    {ro ? "Raportat de client" : "Client reported"}:{" "}
                    {row.errorSource} · {row.errorCode} · {row.safeMessage}
                  </Text>
                )}
                {!!row.endpoint && (
                  <Text style={{ color: "#aaa", fontSize: 12 }}>
                    {row.httpMethod} · {row.endpoint}
                    {row.requestId ? ` · Request ID: ${row.requestId}` : ""}
                  </Text>
                )}
                {count > 1 && (
                  <Text style={{ color: "#ff0044", fontSize: 12 }}>
                    {ro
                      ? `${count} apariții în rapoartele încărcate`
                      : `${count} occurrences in loaded reports`}
                  </Text>
                )}
                <Text style={{ color: "#aaa", fontSize: 12 }}>
                  {row.platform} · v{row.appVersion} ({row.buildVersion}) · OS{" "}
                  {row.osVersion}
                  {row.nativeCrash ? "" : ` · ${row.screen}`}
                </Text>
                <Text style={{ color: "#aaa", fontSize: 12 }}>
                  {new Date(row.occurredAt).toLocaleString(
                    ro ? "ro-RO" : "en-GB",
                  )}{" "}
                  {row.fatal ? "· fatal" : ""}
                </Text>
                <Pressable
                  accessibilityRole="button"
                  testID="client-error-details"
                  onPress={() => setDetail(detail === row.id ? "" : row.id)}
                >
                  <Text style={{ color: "#ff0044", paddingVertical: 8 }}>
                    {ro ? "Detalii tehnice" : "Technical details"}
                  </Text>
                </Pressable>
                {detail === row.id && (
                  <>
                    {!!row.breadcrumbs.length && (
                      <Text selectable style={{ color: "#ccc", fontSize: 11 }}>
                        {row.breadcrumbs.join(" → ")}
                      </Text>
                    )}
                    <Text selectable style={{ color: "#ccc", fontSize: 11 }}>
                      {diagnosticStack(row, ro)}
                    </Text>
                    <Text selectable style={{ color: "#aaa", fontSize: 10 }}>
                      ID: {row.id}
                      {"\n"}Fingerprint: {row.fingerprint}
                    </Text>
                  </>
                )}
              </View>
            ))
          )}
          {query.hasNextPage && (
            <Button
              title={ro ? "Mai multe" : "More"}
              secondary
              disabled={query.isFetching}
              onPress={() => void query.fetchNextPage()}
            />
          )}
          {!!rows.length && (
            <Button
              title={
                ro
                  ? "Exportă JSON (rapoartele încărcate)"
                  : "Export JSON (loaded reports)"
              }
              secondary
              disabled={exporting}
              onPress={() => void download()}
            />
          )}
          {exportFailed && (
            <Text style={{ color: "#fca5a5" }}>
              {ro ? "Exportul nu a reușit." : "Export failed."}
            </Text>
          )}
        </>
      )}
    </View>
  );
}
