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
import { cancellationInput, phoneCopy } from "@packages/app-core/studio/phoneEvent";
import { phonePanel } from "./AccountSections";
import { prepareDashboardImage, uploadDashboardImage } from "../dashboard/media";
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
  const { t,language } = useFlowText(),
    { copy } = usePreferences("copy");
  const words=phoneCopy(language==="ro");
  const [photo,choose]=useState<Awaited<ReturnType<typeof prepareDashboardImage>>>();
  const [transfer,cache]=useState("");
  const [uncertain,reconcile]=useState(false);
  const [error,fail]=useState("");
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
    choose(undefined); cache(""); fail(""); reconcile(false);
    if(!embedded){void query.refetch();void all.refetch();}
  };
  async function checkPublished(url: string) {
    const [list, limit] = await Promise.all([query.refetch(), all.refetch()]);
    if (!list.isSuccess || !limit.isSuccess) return;
    if (list.data?.some(row => row.eventId === event.id && row.imageUrl === url)) reset();
    else reconcile(false);
  }
  const publish = () =>
    void action.run(
      async () => {
        if (uncertain) {
          await checkPublished(transfer);
          return false;
        }
        fail("");
        const fresh = await all.refetch();
        const full = (fresh.data ?? []).filter(item => Date.parse(item.expiresAt) > Date.now()).length >= 3;
        const ended = Date.parse(event.endTime) <= Date.now();
        if (!embedded && !fresh.isError && (full || ended)) {
          tick(Date.now());
          if (ended && !full) fail(copy("organizerUpdates.unavailable"));
          return false;
        }
        if (fresh.isError || full || ended) throw new Error("SLOT_UNAVAILABLE");
        let url=embedded?image:transfer;
        if(!embedded && !url) {
          if(!photo) return false;
          try {
            url=await photo.upload();
            cache(url);
            if (error === words.upload) return false;
          }
          catch {fail(words.upload);return false;}
        }
        if(!embedded && Date.parse(event.endTime)<=Date.now()) throw new Error("EVENT_ENDED");
        try {
          await accountApi(eventPath(event.id) + "/updates", {
            method:"POST",body:{imageUrl:url,caption:caption.trim()||undefined},
          });
        } catch(error) {
          if (!embedded) {
            reconcile(true);
            await checkPublished(url);
          }
          throw error;
        }
        return true;
      },
      undefined,
      ok=>{if(ok) reset();},
    );
  const select = () => {
    if(!embedded) {
      void action.run(async()=>{
        try { return await prepareDashboardImage("organizer-update"); }
        catch {fail(words.invalid);return null;}
      },undefined,local=>{
        if(local) {choose(local);setImage(local.uri);add(true);cache("");fail("");}
      });
      return;
    }
    void action.run(
      () => uploadDashboardImage("organizer-update"),
      undefined,
      (url) => {
        if (url) setImage(url);
      },
    );
  };
  const preview = !!image;
  const content = (
    <>
      {!embedded && <Header
        title={t(adding ? (preview ? "uPreview" : "uNew") : "mUpdates")}
        event={event.title}
        back={back}
      />}
      {query.isPending || all.isPending ? (
        embedded ? <Loading /> : <View style={[phonePanel,{padding:16,minHeight:140}]} accessibilityState={{busy:true}}>
          <Text style={s.text}>{words.global}</Text><Text style={s.note}>{t("uLimit")}</Text>
        </View>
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
            disabled={action.busy || uncertain}
            accessibilityLabel={embedded?t("uPhoto"):words.replace}
            onPress={select}
          >
            {preview ? (
              embedded?<Photo large image={image} title={event.title} subtitle={caption} />:
                <View style={[phonePanel,{padding:12,gap:12}]}>
                  <Image source={{uri:image}} style={{width:"100%",height:280,borderRadius:16}} resizeMode="contain"/>
                  <Text style={{color:c.pink,textAlign:"center",fontWeight:"600"}}>{words.replace}</Text>
                </View>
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
            onChange={text=>setCaption(embedded?text:Array.from(text).slice(0,160).join(""))}
            maxLength={embedded?160:undefined}
            disabled={action.busy || uncertain}
          />
          <Text style={s.note}>
            {embedded ? caption.length : Array.from(caption).length} / 160 · {t("uDuration")}
          </Text>
          {!!error && <Text accessibilityRole="alert" style={s.note}>{error}</Text>}
          {action.feedback}
          {count >= 3 && <Text style={s.note}>{t("uLimitReached")}</Text>}
          <View style={s.footer}>
            <Control
              id={preview ? "post" : "photo"}
              label={uncertain?t("retry"):error===words.upload?words.retry:preview ? copy("organizerUpdates.publish") : t("uPhoto")}
              disabled={!allowed || action.busy || (!uncertain && count >= 3)}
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
          <View style={[phonePanel,{padding:16,gap:12}]}>
          <View style={s.row}>
            <Text style={[s.text, { flex: 1, fontSize: 19 }]}>{words.global}</Text>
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
          </View>
          <Text style={s.heading}>{words.here} · {current.length}</Text>
          {!!error && <Text accessibilityRole="alert" style={s.note}>{error}</Text>}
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
          {!current.length && <View style={[phonePanel,{padding:16,gap:12}]}>
            {!!event.bannerUrl && <Photo image={event.bannerUrl} title={event.title}/>}
            <Text style={s.note}>{copy("organizerUpdates.empty")}</Text>
          </View>}
          <View style={s.footer}>
            {allowed ? (
              <Control
                id="new"
                label={t(count >= 3 ? "uLimitReached" : "uNew")}
                run={select}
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
  const words=phoneCopy(language==="ro");
  const input=cancellationInput(reason,url);
  const prior = submitted ?? request;
  const current = again && prior?.status === "rejected" ? null : prior;
  const valid = !embedded ? input.valid :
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
          if (embedded) { refresh(); throw error; }
          const confirmed = await accountApi<Cancellation | null>(path);
          setUncertain(false);
          if (confirmed) return confirmed;
          setReview(false);
          throw error;
        }
      },
      undefined,
      (saved) => {
        setSubmitted(saved);
        if (!embedded) retry(false);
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
  const reviewReason = review && <>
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
  </>;
  const title = current
    ? t(refund ? "cRefund" : current.status === "pending" ? "cPending" : "mRequest")
    : review
      ? t("cReview")
      : copy("eventCancellation.modalTitle");
  return (
    <>
      {!embedded && <>
        <Header back={back} title={current?t("mRequest"):title} event={current?event.title:words.progress(review?2:1)}/>
        {!current && <View style={s.row} accessible={false}>{[true,review].map((filled,i)=>
          <View key={i} style={{height:5,borderRadius:6,flex:1,backgroundColor:filled?c.pink:"#303039"}}/>)}</View>}
        <View style={[phonePanel,s.row,{padding:14}]}>
          <EventImage style={{width:54,height:54,borderRadius:15}} uri={event.bannerUrl ?? undefined}/>
          <View style={{flex:1,gap:4}}><Text style={s.text}>{event.title}</Text>
            <Text style={s.note}>{[event.locationName,date].filter(Boolean).join(" · ")}</Text>
            {review && !current && sold!=null && <Text style={s.note}>{words.sold(sold)}</Text>}
          </View>
        </View>
      </>}
      {current ? (
        <>
          {embedded ? <View style={[s.card, { minHeight: 232, alignItems: "center", justifyContent: "center", gap: 18 }]}>
            <Clock size={34} color="#FFBC73" />
            <Text style={s.heading}>{title}</Text>
            <Text style={[s.note, { textAlign: "center" }]}>
              {copy("eventCancellation.status." + current.status)}
            </Text>
          </View> : <>
            <View style={[phonePanel,{padding:16,gap:12},current.status==="pending"&&{backgroundColor:"#30221d"}]}>
              <View style={s.row}>
                {current.status==="rejected"?<AlertTriangle color="#ff8299" size={18}/>:<Clock color="#ffbd76" size={18}/>}
                <Text style={[s.text,{flex:1,color:current.status==="rejected"?"#ff8299":"#ffbd76"}]}>
                  {current.status==="rejected"?words.declined:title}
                </Text>
              </View>
              <Text style={s.note}>{copy("eventCancellation.status."+current.status)}</Text>
            </View>
            {!!current.adminNote && <View style={[phonePanel,{padding:16,gap:12}]}>
              <Text style={s.text}>{words.review}</Text><Text style={s.note}>{current.adminNote}</Text>
            </View>}
          </>}
          <View style={embedded?s.card:[phonePanel,{padding:16,gap:12}]}>
            <Text style={s.text}>{embedded?copy("eventCancellation.reason"):words.reason}</Text>
            <Text style={s.note}>{current.reason}</Text>
            {embedded && !!current.adminNote && <Text style={s.note}>{current.adminNote}</Text>}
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
            {(embedded || current.status!=="rejected" || readOnly) &&
              <Control secondary id="exit" label={embedded?t("cBack"):words.backEvent} run={exit} />}
          </View>
        </>
      ) : (
        <>
          {embedded && <Photo
            title={event.title}
            image={event.bannerUrl}
            subtitle={
              date + "   ·   " + (review && sold != null ? sold + " " + t("tickets") : event.locationName)
            }
          />}
          {review ? (
            <>
              {embedded ? reviewReason : <View style={[phonePanel,{padding:16,gap:8}]}>{reviewReason}</View>}
              {!embedded && <Text style={s.heading}>{words.nextSteps}</Text>}
              <View style={[s.card,!embedded && phonePanel]}>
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
              <View style={[s.card,!embedded && phonePanel, s.row, { backgroundColor: "#251F1A" }]}>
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
                maxLength={embedded?4000:undefined}
              />
              {!embedded && <Text style={s.note}>{input.count} / 4000 {input.count<10 && " · "+words.minimum}</Text>}
              <Field label={t("cEvidence")} value={url} onChange={setUrl} placeholder="https://" />
              {!embedded && !input.secure && <Text accessibilityRole="alert" style={s.note}>{words.linkError}</Text>}
            </>
          )}
          {(!uncertain || embedded) && action.feedback}
          {uncertain && !embedded && <>
            <Text accessibilityLiveRegion="polite" style={s.note}>{action.busy ? words.verifying : t("cState")}</Text>
            <Control id="verify" label={t("retry")} disabled={action.busy} run={()=>
              void action.run(()=>accountApi<Cancellation|null>(path),undefined,value=>{
                setUncertain(false);
                setReview(false);
                if(value) { setSubmitted(value); retry(false); refresh(); }
              })
            }/>
          </>}
          {uncertain && embedded && (
            <Feedback
              title={action.busy && !embedded ? words.verifying : t("cState")}
              retry={() =>
                void action.run(
                  async () => await accountApi<Cancellation | null>(path),
                  undefined,
                  (value) => {
                    if (value) {
                      setSubmitted(value);
                      if (!embedded) { setReview(false); retry(false); refresh(); }
                    } else {
                      setUncertain(false);
                      if (!embedded) setReview(false);
                    }
                  },
                )
              }
            />
          )}
          {(!uncertain || embedded) && <View style={s.footer}>
            <Control
              id={review ? "send" : "review"}
              label={t(review ? "cSubmit" : "cReview")}
              disabled={!valid || readOnly || action.busy || uncertain}
              run={review ? send : () => setReview(true)}
            />
          </View>}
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
