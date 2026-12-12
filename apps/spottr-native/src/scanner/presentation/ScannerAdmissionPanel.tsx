"use client";

import { View } from "react-native";
import { RefreshCw } from "lucide-react-native";

import { Text } from "../../ui/Text";
import { Action, dColors as colors } from "../../dashboard/common";

import { formatDate } from "../../data/events";
import { ScannerPanel, s } from "../ScannerPanel";

import { OfflinePackageStatus } from '../OfflinePackageStatus';

import type { ScannerScreenModel } from "../useScannerController";

export function ScannerAdmissionPanel({model, conflicts, pending}: {model: ScannerScreenModel; conflicts: NonNullable<ScannerScreenModel['offlineState']>['scans']; pending: number}) {
 const { busy, copy, error, event, events, focused, foreground, language, navigation, offline, offlineError, offlineState, prepare, removeOfflinePackage, result, selected, submit, syncOfflinePackage, scannerKey, work }=model;
 if(!event)return null;
 return (<ScannerPanel
                key={scannerKey}
                eventId={event.id}
                totals={offline || model.totals.isError ? undefined : model.totals.data}
                totalsError={model.totals.error ?? events.error}
                onRetryTotals={() => events.isError ? void events.refetch({cancelRefetch:false}) : void model.totals.refetch({cancelRefetch:false})}
                offlineSummary={offline ? {
                  confirmed: model.totals.isError ? undefined : model.totals.data,
                  onReconnect: model.reconnect,
                  checking: events.isFetching,
                } : undefined}
                onClearResult={model.clearResult}
                onHistory={() => navigation.navigate('ScannerHistory', { eventId: selected, eventTitle: event.title, startTime:event.startTime, totals:offline || model.totals.isError ? undefined : model.totals.data })}
                onManage={model.canManage ? model.setTab : undefined}
                showOffline={!!pending || !!conflicts.length || offline || !!offlineError}
                eventTitle={event?.title}
                gateStatus={{ connection: offline ? 'offline' : events.isError || events.isPending ? 'checking' : 'online', pending, state: offlineState }}
                onPrepare={prepare}
                canPrepare={!!event && focused && foreground}
                active={
                  !!event &&
                  focused &&
                  foreground &&
                  !events.isError &&
                  !offlineError &&
                  !offlineState?.revoked &&
                  Date.parse(event.endTime) > Date.now()
                }
                busy={busy || work}
                result={result}
                error={error}
                onScan={submit}
              >
                <View
                  testID="scanner-offline-controls"
                  style={[
                    s.row,
                    {
                      flexWrap: "wrap",
                      justifyContent: "space-between",
                      gap: 12,
                      borderTopWidth: 1,
                      borderColor: "#ffffff1a",
                      paddingTop: 16,
                      marginTop: 16,
                    },
                  ]}
                >
                  <View style={{ flexShrink: 1, gap: 4 }}>
                    <OfflinePackageStatus state={offlineState} />
                    {pending > 0 && (
                      <Text
                        style={[
                          s.tiny,
                          { fontWeight: "600", color: "#fde68a" },
                        ]}
                      >
                        {copy("validation.offlinePending", { count: pending })}
                      </Text>
                    )}
                    {offlineError ? (
                      <Text style={s.error}>{offlineError}</Text>
                    ) : null}
                    {offlineState?.revoked ? (
                      <Text style={s.error}>
                        {copy("scanner.sessionUnavailable")}
                      </Text>
                    ) : null}
                  </View>
                  <View style={[s.row, { gap: 8, flexWrap: "wrap" }]}>
                    {offlineState?.snapshot && (
                      <Action
                        secondary
                        title={copy("validation.offlineRemove")}
                        style={{
                          height: 36,
                          minHeight: 36,
                          paddingHorizontal: 12,
                          backgroundColor: "transparent",
                          borderWidth: 1,
                          borderColor: "#ffffff1a",
                        }}
                        textStyle={{ color: colors.muted, fontSize: 12 }}
                        disabled={pending > 0 || work || busy}
                        onPress={removeOfflinePackage}
                      />
                    )}
                    {pending > 0 && <Action
                      icon={RefreshCw}
                      title={copy('validation.syncNow')}
                      style={[
                        s.accentButton,
                        { height: 36, minHeight: 36, paddingHorizontal: 12 },
                      ]}
                      textStyle={{ color: colors.accent, fontSize: 12 }}
                      disabled={
                        !event || offline || busy || work || events.isError
                      }
                      onPress={syncOfflinePackage}
                    />}
                  </View>
                </View>
                {conflicts.length > 0 && (
                  <View
                    style={{
                      marginTop: 12,
                      gap: 10,
                      paddingHorizontal: 12,
                      paddingVertical: 10,
                      borderRadius: 8,
                      borderWidth: 1,
                      borderColor: "#fbbf2440",
                      backgroundColor: "#fbbf240f",
                    }}
                  >
                    <Text
                      style={[s.muted, { fontWeight: "600", color: "#fef3c7" }]}
                    >
                      {copy("validation.offlineConflictsTitle", {
                        count: conflicts.length,
                      })}
                    </Text>
                    <Text style={[s.tiny, { color: "#fde68a" }]}>
                      {copy("validation.offlineConflictHint")}
                    </Text>
                    {conflicts.map((scan) => (
                      <View key={scan.clientScanId} style={{ gap: 4 }}>
                        <Text style={s.tiny}>
                          {scan.ticketType} ·{" "}
                          {copy(
                            "validation.offlineConflict." + scan.serverStatus,
                          )}
                        </Text>
                        <Text selectable style={s.tiny}>
                          {scan.ticketId} ·{" "}
                          {formatDate(scan.scannedAt, language, true)}
                        </Text>
                      </View>
                    ))}
                  </View>
                )}
              </ScannerPanel>);
}
