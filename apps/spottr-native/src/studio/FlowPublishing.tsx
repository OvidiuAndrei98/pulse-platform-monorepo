import React, { useEffect, useState } from "react";
import { Image, Pressable, StyleSheet, View } from "react-native";
import { DesktopForm } from "./DesktopForm";
import { useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Clock, ImagePlus, Trash2 } from "lucide-react-native";
import { LinearGradient } from "expo-linear-gradient";
import type { components } from "@packages/api-client/schema";
import { studioEventMetrics } from "@packages/app-core/events/dashboardEvents";
import { useAuth, accountApi } from "../auth/AuthProvider";
import { usePreferences } from "../usePreferences";
import { eventPath, validHttps } from "../dashboard/data";
import { useStudioBackStep } from "../dashboard/StudioBack";
import { useDashboardQuery, Field, useAction } from "../dashboard/common";
import { uploadDashboardImage } from "../dashboard/media";
import { Text } from "../ui/Text";
import { AppModal } from "../ui/AppModal";
import { Feedback, Loading, EventImage, useOpenLink } from "../ui/common";
import type { ManagementPart, Cancellation } from "./FlowManage";
import { FlowBack, useFlowText, PosterTitle } from "./FlowControls";
import { studioTitleRow, flowColors as c, useFlowLayout } from "./flowTheme";

type Update = components["schemas"]["OrganizerEventUpdateResponse"];
function Control({
  label,
  id,
  run,
  disabled = false,
  secondary = false,
}: {
  label: string;
  id: string;
  run: () => void;
  disabled?: boolean;
  secondary?: boolean;
}) {
  return (
    <Pressable
      testID={"flow-publish-" + id}
      accessibilityRole="button"
      disabled={disabled}
      onPress={run}
      style={({ pressed }) => [
        s.action,
        { backgroundColor: secondary ? "#27272D" : c.pink, opacity: disabled ? 0.48 : pressed ? 0.85 : 1 },
      ]}
    >
      <Text style={s.text}>{label}</Text>
    </Pressable>
  );
}
function Header({ title, event, back }: { title: string; event: string; back: () => void }) {
  return (
    <View style={studioTitleRow}>
      <FlowBack onPress={back} />
      <View style={{ flex: 1, gap: 5 }}>
        <Text style={s.heading}>{title}</Text>
        <Text style={s.note}>{event}</Text>
      </View>
    </View>
  );
}
function Photo({
  image,
  title,
  subtitle,
  large = false,
}: {
  image?: string;
  title: string;
  subtitle?: string;
  large?: boolean;
}) {
  const { wide } = useFlowLayout();
  return (
    <View
      style={[
        s.card,
        {
          minHeight: large ? (wide ? 310 : 340) : wide ? 162 : 185,
          padding: 0,
          overflow: "hidden",
          justifyContent: "flex-end",
        },
      ]}
    >
      <EventImage style={StyleSheet.absoluteFill} uri={image} fadeIn={false} />
      <LinearGradient
        style={{ flexGrow: 1, padding: 18, gap: 12, justifyContent: "flex-end" }}
        colors={["#0000", "#070709ef"]}
      >
        <PosterTitle title={title} size={wide ? 54 : 42} />
        {!!subtitle && <Text style={s.text}>{subtitle}</Text>}
      </LinearGradient>
    </View>
  );
}
export function FlowUpdates({ event, exit, busy, readOnly, embedded }: ManagementPart) {
  const { t } = useFlowText(),
    { copy } = usePreferences("copy");
  const { user } = useAuth("account"),
    client = useQueryClient();
  const query = useDashboardQuery<Update[] | null>("/events/" + event.id + "/updates");
  const all = useDashboardQuery<Update[] | null>("/organizers/" + user?.id + "/updates");
  const [adding, add] = useState(false),
    [image, setImage] = useState(""),
    [caption, setCaption] = useState("");
  const [removal, ask] = useState<Update>(),
    [time, tick] = useState(Date.now);
  const action = useAction();
  useEffect(() => {
    busy(action.busy);
    return () => busy(false);
  }, [action.busy, busy]);
  useEffect(() => {
    const timer = setInterval(() => tick(Date.now()), 30000);
    return () => clearInterval(timer);
  }, []);
  const live = (u: Update) => Date.parse(u.expiresAt) > time;
  const current = (query.data ?? []).filter((row) => row.eventId === event.id && live(row));
  const count = (all.data ?? []).filter(live).length;
  const allowed = !readOnly && event.status === "published" && Date.parse(event.endTime) > time;
  const back = () => {
    if (action.busy) return;
    if (removal) return ask(undefined);
    if (adding) return add(false);
    exit();
  };
  useStudioBackStep(adding || removal || action.busy ? back : undefined);
  const reset = () => {
    for (const key of ["event-updates", "organizer-updates", "social-feed"])
      void client.invalidateQueries({ queryKey: [key] });
    ask(undefined);
    add(false);
    setImage("");
    setCaption("");
  };
  const publish = () =>
    void action.run(
      async () => {
        const fresh = await all.refetch();
        if (
          fresh.isError ||
          (fresh.data ?? []).filter(live).length >= 3 ||
          Date.parse(event.endTime) <= Date.now()
        )
          throw new Error("SLOT_UNAVAILABLE");
        await accountApi(eventPath(event.id) + "/updates", {
          method: "POST",
          body: { imageUrl: image, caption: caption.trim() || undefined },
        });
      },
      undefined,
      reset,
    );
  const select = () =>
    void action.run(
      () => uploadDashboardImage("organizer-update"),
      undefined,
      (url) => {
        if (url) setImage(url);
      },
    );
  const preview = !!image;
  const content = (
    <>
      {!embedded && <Header
        title={t(adding ? (preview ? "uPreview" : "uNew") : "mUpdates")}
        event={event.title}
        back={back}
      />}
      {query.isPending || all.isPending ? (
        <Loading />
      ) : query.isError || all.isError ? (
        <Feedback
          title={t("loadError")}
          retry={() => {
            void query.refetch();
            void all.refetch();
          }}
        />
      ) : adding ? (
        <>
          <Pressable
            accessibilityRole="button"
            disabled={action.busy}
            accessibilityLabel={t("uPhoto")}
            onPress={select}
          >
            {preview ? (
              <Photo large image={image} title={event.title} subtitle={caption} />
            ) : (
              <LinearGradient
                style={[s.card, { minHeight: 268, alignItems: "center", justifyContent: "center", gap: 25 }]}
                colors={["#221C28", "#5A1C32"]}
                start={{ x: 0, y: 0.5 }}
                end={{ x: 1, y: 0.7 }}
              >
                <ImagePlus size={38} color={c.pink} />
                <Text style={s.heading}>{t("uPhoto")}</Text>
                <Text style={s.note}>{t("uRules")}</Text>
              </LinearGradient>
            )}
          </Pressable>
          <Field
            testID="flow-update-caption"
            label={t("uCaption")}
            value={caption}
            onChange={setCaption}
            maxLength={160}
            disabled={action.busy}
          />
          <Text style={s.note}>
            {caption.length} / 160 · {t("uDuration")}
          </Text>
          {action.feedback}
          {count >= 3 && <Text style={s.note}>{t("uLimitReached")}</Text>}
          <View style={s.footer}>
            <Control
              id={preview ? "post" : "photo"}
              label={preview ? copy("organizerUpdates.publish") : t("uPhoto")}
              disabled={!allowed || action.busy || count >= 3}
              run={preview ? publish : select}
            />
          </View>
        </>
      ) : embedded ? <>
        <View style={s.row}>
          <Text style={[s.heading,{flex:1,fontSize:18}]}>{t("mUpdates")}</Text>
          {allowed && <View style={{minWidth:162}}><Control id="new" label={t(count>=3?"uLimitReached":"uNew")}
            run={()=>add(true)} disabled={count>=3 || action.busy}/></View>}
        </View>
        {current.map(row=><View key={row.id} style={[s.card,s.row]}>
          <Image source={{uri:row.imageUrl}} style={{width:50,height:50,borderRadius:10}}/>
          <View style={{flex:1,gap:5}}><Text style={s.text}>{row.caption || event.title}</Text>
            <Text style={s.note}>{Math.ceil((Date.parse(row.expiresAt)-time)/60000)} min</Text></View>
          {!readOnly && <Pressable accessibilityRole="button" disabled={action.busy} accessibilityLabel={copy("organizerUpdates.delete")} onPress={()=>ask(row)} style={{padding:12}}>
            <Trash2 size={18} color={c.pink}/>
          </Pressable>}
        </View>)}
        {!current.length && <Text style={s.note}>{copy("organizerUpdates.empty")}</Text>}
        <Text style={s.note}>{allowed ? t("uLimit") : copy("organizerUpdates.unavailable")} · {count} / 3</Text>
      </> : (
        <>
          <View style={s.row}>
            <Text style={[s.text, { flex: 1, fontSize: 19 }]}>{t("uLive")}</Text>
            <Text style={s.note}>{count} / 3</Text>
          </View>
          <View style={[s.row, { gap: 5 }]}>
            {[0, 1, 2].map((n) => (
              <View
                key={n}
                style={{
                  flex: 1,
                  height: 6,
                  borderRadius: 6,
                  backgroundColor: n < count ? c.pink : "#34343D",
                }}
              />
            ))}
          </View>
          <Text style={s.note}>{t("uLimit")}</Text>
          {current.map((row) => {
            const minutes = Math.ceil((Date.parse(row.expiresAt) - time) / 60000);
            return (
              <View key={row.id} style={{ gap: 14 }}>
                <Photo title={event.title} image={row.imageUrl} subtitle={row.caption} />
                <View style={s.card}>
                  <View style={s.row}>
                    <Clock size={18} color={c.pink} />
                    <Text style={s.note}>
                      {Math.floor(minutes / 60)} h {minutes % 60} min
                    </Text>
                  </View>
                  {!readOnly && (
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => ask(row)}
                      style={[s.row, { minHeight: 44 }]}
                    >
                      <Trash2 size={18} color={c.pink} />
                      <Text style={s.text}>{copy("organizerUpdates.delete")}</Text>
                    </Pressable>
                  )}
                </View>
              </View>
            );
          })}
          {!current.length && <Text style={s.note}>{copy("organizerUpdates.empty")}</Text>}
          <View style={s.footer}>
            {allowed ? (
              <Control
                id="new"
                label={t(count >= 3 ? "uLimitReached" : "uNew")}
                run={() => add(true)}
                disabled={count >= 3 || action.busy}
              />
            ) : (
              <Text style={s.note}>{copy("organizerUpdates.unavailable")}</Text>
            )}
          </View>
        </>
      )}
      {removal && (
        <AppModal title={t("uRemove")} open presentation="sheet" dismissible={!action.busy} onClose={back}>
          <View style={{ gap: 12 }}>
            {action.feedback}
            <Control
              id="remove"
              label={copy("organizerUpdates.delete")}
              run={() =>
                void action.run(
                  () => accountApi(eventPath(event.id) + "/updates/" + removal.id, { method: "DELETE" }),
                  undefined,
                  reset,
                )
              }
              disabled={action.busy || readOnly}
            />
            <Control id="cancel" label={t("teamCancel")} run={back} secondary disabled={action.busy} />
          </View>
        </AppModal>
      )}
    </>
  );
  return embedded && adding ? <DesktopForm title={t(preview?"uPreview":"uNew")} dirty={preview||!!caption} busy={action.busy} close={back}>
    {content}
  </DesktopForm> : content;
}
export function FlowCancellation({
  embedded,
  event,
  busy,
  exit,
  readOnly,
  request,
  refresh,
  finance,
}: ManagementPart & { request?: Cancellation | null; refresh: () => void; finance: () => void }) {
  const { t, language } = useFlowText(),
    { copy } = usePreferences("copy");
  const [review, setReview] = useState(false),
    [reason, explain] = useState(""),
    [url, setUrl] = useState(""),
    [again, retry] = useState(false);
  const [submitted, setSubmitted] = useState<Cancellation>();
  const [uncertain, setUncertain] = useState(false);
  const action = useAction(),
    link = useOpenLink();
  const prior = submitted ?? request;
  const current = again && prior?.status === "rejected" ? null : prior;
  const valid =
    Array.from(reason.trim()).length >= 10 &&
    Array.from(reason.trim()).length <= 4000 &&
    (!url.trim() || validHttps(url.trim()));
  const path = eventPath(event.id) + "/cancellation-request";
  const back = () => {
    if (action.busy) return;
    if (review && !current) return setReview(false);
    if (again && !current) return retry(false);
    exit();
  };
  useStudioBackStep(embedded || review || again || action.busy ? back : undefined);
  useEffect(() => {
    busy(action.busy);
    return () => busy(false);
  }, [busy, action.busy]);
  const send = () => {
    if (!valid || !review || readOnly || current || uncertain) return;
    void action.run(
      async () => {
        try {
          return await accountApi<Cancellation>(path, {
            method: "POST",
            body: { reason: reason.trim(), evidenceUrl: url.trim() || undefined },
          });
        } catch (error) {
          setUncertain(true);
          refresh();
          throw error;
        }
      },
      undefined,
      (saved) => {
        setSubmitted(saved);
        setReview(false);
        refresh();
      },
    );
  };
  const sold = studioEventMetrics(event).sold;
  const date = new Date(event.startTime).toLocaleString(language === "ro" ? "ro-RO" : "en-GB", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Europe/Bucharest",
  });
  const refund = current?.status === "refunding" || current?.status === "failed";
  const title = current
    ? t(refund ? "cRefund" : current.status === "pending" ? "cPending" : "mRequest")
    : review
      ? t("cReview")
      : copy("eventCancellation.modalTitle");
  return (
    <>
      {!embedded && <Header back={back} title={title} event={event.title} />}
      {current ? (
        <>
          <View style={[s.card, { minHeight: 232, alignItems: "center", justifyContent: "center", gap: 18 }]}>
            <Clock size={34} color="#FFBC73" />
            <Text style={s.heading}>{title}</Text>
            <Text style={[s.note, { textAlign: "center" }]}>
              {copy("eventCancellation.status." + current.status)}
            </Text>
          </View>
          <View style={s.card}>
            <Text style={s.text}>{copy("eventCancellation.reason")}</Text>
            <Text style={s.note}>{current.reason}</Text>
            {!!current.adminNote && <Text style={s.note}>{current.adminNote}</Text>}
            {!!current.evidenceUrl && (
              <Control
                secondary
                id="evidence"
                label={copy("eventCancellation.evidence")}
                run={() => void link.open(current.evidenceUrl!)}
              />
            )}
            {link.error && <Text style={s.note}>{t("loadError")}</Text>}
          </View>
          {refund && <Control secondary id="finance" label={t("cFinance")} run={finance} />}
          {current.status === "rejected" && !readOnly && (
            <Control id="again" label={t("cAgain")} run={() => retry(true)} />
          )}
          <View style={s.footer}>
            <Control secondary id="exit" label={t("cBack")} run={exit} />
          </View>
        </>
      ) : (
        <>
          <Photo
            title={event.title}
            image={event.bannerUrl}
            subtitle={
              date + "   ·   " + (review && sold != null ? sold + " " + t("tickets") : event.locationName)
            }
          />
          {review ? (
            <>
              <View style={s.row}>
                <Text style={[s.text, { flex: 1 }]}>{copy("eventCancellation.reason")}</Text>
                <Pressable
                  accessibilityRole="button"
                  onPress={back}
                  style={{ minHeight: 44, justifyContent: "center" }}
                >
                  <Text style={{ color: c.pink }}>{t("changeItems")}</Text>
                </Pressable>
              </View>
              <Text style={s.note}>{reason.trim()}</Text>
              {!!url.trim() && <Text style={s.note}>{url.trim()}</Text>}
              <View style={s.card}>
                {[1, 2, 3].map((n) => (
                  <View key={n} style={[s.row, { minHeight: 67 }]}>
                    <View
                      style={{
                        width: 11,
                        height: 11,
                        borderRadius: 6,
                        backgroundColor: n === 1 ? c.pink : "#656570",
                      }}
                    />
                    <View style={{ flex: 1, gap: 6 }}>
                      <Text style={s.text}>{t("cStep" + n)}</Text>
                      <Text style={s.note}>{t("cDesc" + n)}</Text>
                    </View>
                  </View>
                ))}
              </View>
            </>
          ) : (
            <>
              <View style={[s.card, s.row, { backgroundColor: "#251F1A" }]}>
                <AlertTriangle color="#FFBB76" size={22} />
                <View style={{ flex: 1, gap: 6 }}>
                  <Text style={s.text}>{t("cWarning")}</Text>
                  <Text style={s.note}>{t("cWarn")}</Text>
                </View>
              </View>
              <Field
                testID="flow-cancel-reason"
                label={t("cReason")}
                value={reason}
                onChange={explain}
                multiline
                maxLength={4000}
              />
              <Field label={t("cEvidence")} value={url} onChange={setUrl} placeholder="https://" />
            </>
          )}
          {action.feedback}
          {uncertain && (
            <Feedback
              title={t("cState")}
              retry={() =>
                void action.run(
                  async () => await accountApi<Cancellation | null>(path),
                  undefined,
                  (value) => {
                    if (value) setSubmitted(value);
                    else setUncertain(false);
                  },
                )
              }
            />
          )}
          <View style={s.footer}>
            <Control
              id={review ? "send" : "review"}
              label={t(review ? "cSubmit" : "cReview")}
              disabled={!valid || readOnly || action.busy || uncertain}
              run={review ? send : () => setReview(true)}
            />
          </View>
        </>
      )}
    </>
  );
}
const s = StyleSheet.create({
  heading: { color: c.ink, fontSize: 23, fontWeight: "700", letterSpacing: -0.65 },
  text: { color: c.ink, fontSize: 15, fontWeight: "600", flexShrink: 1 },
  note: { color: c.muted, fontSize: 14, lineHeight: 20, flexShrink: 1 },
  action: { minHeight: 54, alignItems: "center", justifyContent: "center", padding: 14, borderRadius: 40 },
  card: { padding: 17, borderRadius: 22, borderCurve: "continuous", gap: 14, backgroundColor: c.panel },
  row: { flexDirection: "row", alignItems: "center", gap: 12 },
  footer: { flexGrow: 1, justifyContent: "flex-end" },
});
