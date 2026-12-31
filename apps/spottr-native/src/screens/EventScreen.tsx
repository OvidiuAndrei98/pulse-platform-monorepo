import { openAccountPage } from '../navigation/accountNavigation';
import { AccentPressable } from '../ui/AccentPressable';
import { GlassPressable } from '../ui/GlassPressable';
import { GlassButtonGroup } from '../ui/GlassButtonGroup';
import { ActionIcon } from '../ui/ActionIcon';
import { haptic } from "../ui/haptics";
import { ToastHost } from '../ui/ToastHost';
import { useToast } from '../ui/ToastProvider';
import { EventStory } from '../story/EventStory';
import React, { useEffect, useRef, useState } from "react";
import {
  Platform,
  ScrollView,
  Share,
  StyleSheet,
  View,
  useWindowDimensions,
} from "react-native";
import { BadgeCheck, CalendarDays, Share2, Ticket as TicketIcon, UserRound, Music2, MapPin,UsersRound } from "lucide-react-native";
import { LinearGradient } from "expo-linear-gradient";
import { useQuery } from "@tanstack/react-query";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { queryClient, useEvent } from "../data/queries";
import { availableTickets, eventUrl, formatDate, isLive } from "../data/events";
import { ApiError, eventsApi } from "../data/api";
import { useEventClock } from "../data/useEventClock";
import { usePreferences } from "../usePreferences";
import { WEB_URL } from "../config";
import { EventImage, Feedback, Loading, useOpenLink } from "../ui/common";
import { Text } from "../ui/Text";
import { MotionPressable as Pressable } from "../ui/MotionPressable";
import { AnimatedBookmark } from "../ui/AnimatedBookmark";
import { colors } from "../ui/theme";
import type { RootParamList } from "../navigation/types";
import {
  formatRon,
} from "@packages/app-core/events/serviceFee";
import { AppSheetScrollView } from "../ui/AppSheetScrollView";
import { AppSheet } from "../ui/AppSheet";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { accountApi, useAuth } from "../auth/AuthProvider";
import { EventSocial } from "../ui/EventSocial";
import { checkoutTotals, validSelection, parseBooking, type Quantities } from "../checkout/data";
import { changeTicketQuantity, retainAvailableTickets,ticketSelectionMode } from '@packages/app-core/checkout/ticketAvailability';
import { publicProgram } from '@packages/app-core/events/program';
import { eventDirections } from '@packages/app-core/events/directions';
import { accessHours } from '@packages/app-core/events/accessSchedule';
import { randomUUID } from "expo-crypto";
import { changeGroups, checkoutItem, groupKey } from "@packages/app-core/checkout/offers";
import { beginHandoff, grantFor, withUnlocks, type Grant } from "../checkout/privateTickets";
import { UnlockTickets } from "../checkout/UnlockTickets";
import { EventTicketPicker } from '../checkout/EventTicketPicker';
import { OrganizerUpdates } from '../profiles/OrganizerUpdates';
import { EventAttendees } from '../social/EventAttendees';
import { PurchaseSuccessHost } from '../checkout/PurchaseSuccessSheet';
import {ActionButton as UIActionButton} from '../ui/ActionButton';
import {PlanTicketRecipients,type RecipientTaskDraft} from '../outings/PlanTicketRecipients';

export function EventScreen({
  route,
  navigation,
}: NativeStackScreenProps<RootParamList, "Event" | "EventDetails">) {
  const isSheet = route.params.presentation !== "page";
  const ContentScroll = isSheet ? AppSheetScrollView : ScrollView;
  const safe = useSafeAreaInsets();
  const { user, controller } = useAuth('account');
  const [buying, setBuying] = useState(false), [purchaseError, setPurchaseError] = useState<string | null>(null);
  const pending = useRef(false), revision = useRef(0);
  useEffect(() => { revision.current++; pending.current = false; setBuying(false); setPurchaseError(null); return () => { revision.current++; }; }, [route.params.id, user?.id]);
  const { copy, language, saved, toggleSaved, ready } = usePreferences();
  const toast = useToast();
  const [storyOpen, setStoryOpen] = useState(false);
  const [friendPurchase,setFriendPurchase]=useState(false);
  const friendRecipientDraft=useRef<RecipientTaskDraft|null>(null);
  const [unlocked,setUnlocked]=useState<Grant[]>([]);
  useEffect(()=>setUnlocked([]),[route.params.id,user?.id]);
  const query = useEvent(route.params.id),
    now = useEventClock(query.data,Math.min(...unlocked.map(row=>row.expires))),
    ownerToken=controller.getToken(),
    event=React.useMemo(()=>withUnlocks(query.data,unlocked,ownerToken,now),[query.data,unlocked,ownerToken,now]),
    { height } = useWindowDimensions();
  const directions = query.isError || query.isFetching ? undefined : eventDirections(event, now);
  const organizer = useQuery({
    queryKey: ["profile", event?.organizerId],
    enabled: !!event?.organizerId,
    queryFn: ({ signal }) => eventsApi.profile(event!.organizerId, signal),
  });
  const link = useOpenLink(),
    [shareError, setShareError] = useState(false),
    [quantities, setQuantities] = useState<Quantities>({});
  const selectionOwner=useRef<string|undefined>(undefined);
  useEffect(() => {
    if(!event)return;
    const owner=event.id+':'+(user?.id??'guest');
    if(selectionOwner.current!==owner){selectionOwner.current=owner;const first=availableTickets(event,now).find(t=>t.groupOffer?.individualSales!==false);setQuantities(first?{[first.id]:1}:{});return;}
    setQuantities(current=>retainAvailableTickets(event.ticketTypes,current,now));
  }, [event,now,user?.id]);
  const totals=event?checkoutTotals(event,quantities):null;
  const freeSelection=totals?.count===1&&totals.subtotal===0;
  const missing = query.error instanceof ApiError && query.error.status === 404;
  const close = () => navigation.goBack();
  const ended = !!event && Date.parse(event.endTime) <= now;
  const external = event?.externalTicketUrl;
  const ownEvent = !!user && event?.organizerId === user.id;
  const canBuy = !ended && !ownEvent && (!!external || !!event&&validSelection(event,quantities,user?.id,now));
  const signIn = () => navigation.navigate("Auth", { mode: "login", returnEvent: route.params.id });
  const purchase = async () => {
    if (!event || !canBuy || pending.current) return;
    if (external) { void link.open(external); return; }
    if (!totals?.count) return;
    if (freeSelection && !user) { signIn(); return; }
    const selectionSnapshot={...quantities};
    pending.current = true; setBuying(true); setPurchaseError(null);
    const version = revision.current, token = controller.getToken();
    let verified = false;
    try {
      const publicEvent = await eventsApi.event(event.id);
      if (version !== revision.current || controller.getToken() !== token) return;
      queryClient.setQueryData(["event", event.id], publicEvent);
      const fresh=withUnlocks(publicEvent,unlocked,token);
      verified = true;
      if (!validSelection(fresh, selectionSnapshot, user?.id)) { setPurchaseError("checkout.selectionUnavailable"); return; }
      const freshTotals=checkoutTotals(fresh,selectionSnapshot);
      const mode=ticketSelectionMode(fresh.ticketTypes,selectionSnapshot);
      if (mode==="paid") {
        const offers=unlocked.filter(row=>selectionSnapshot[row.ticket.id] && row.owner===token && row.eventId===event.id);
        const offerRef=offers.length ? randomUUID() : undefined;
        if (offerRef) beginHandoff(offerRef,offers);
        navigation.navigate("Checkout", {eventId:event.id,quantities:selectionSnapshot,...(offerRef && {offerRef})});
        return;
      }
      if(mode!=='free'){setQuantities({});setPurchaseError('checkout.selectionUnavailable');return;}
      const freshTicket=freshTotals.tickets[0]!;
      if (!user) { signIn(); return; }
      parseBooking(await accountApi('/events/' + event.id + '/tickets/book', { token, method: 'POST', body: { items: [checkoutItem(freshTicket,selectionSnapshot,grantFor(unlocked,event.id,freshTicket.id,token))] } }));
      if (version !== revision.current || controller.getToken() !== token) return;
      for (const key of ['tickets', 'orders', 'event', 'event-social', 'event-friends', 'social-feed']) void queryClient.invalidateQueries({ queryKey: [key] });
      openAccountPage(navigation, 'Tickets', true);
    } catch (cause) {
      if (version !== revision.current || controller.getToken() !== token) return;
      setPurchaseError(cause instanceof ApiError && cause.status === 409 ? 'checkout.selectionUnavailable' : verified ? 'eventSheet.purchaseError' : 'checkout.availabilityCheckFailed');
      if (cause instanceof ApiError && cause.status === 409) void query.refetch();
    } finally { if (version === revision.current) { pending.current = false; setBuying(false); } }
  };
  const total = totals?.total??0;
  const share = async () => {
    if (!event) return;
    setShareError(false);
    try {
      if (Platform.OS === 'web' && !navigator.share) {
        await navigator.clipboard.writeText(eventUrl(WEB_URL, event.id));
        toast.show({ key: 'toast.linkCopied' });
        return;
      }
      await Share.share({
        title: event.title,
        message: event.title + "\n" + eventUrl(WEB_URL, event.id),
      });
    } catch (error) {
      if (!(error instanceof Error && error.name === 'AbortError')) { setShareError(true); toast.show({ key: 'feedback.shareFailed', kind: 'error' }); }
    }
  };
  const nativeSheet = isSheet && Platform.OS !== "web";
  const footer = event && !missing ? (
    <GlassButtonGroup testID="event-actions" style={[s.footer, !isSheet && { paddingBottom: Math.max(12, safe.bottom) }]}>
      <GlassPressable fallback={Pressable}
        testID="event-sheet-bookmark"
        disabled={!ready}
        accessibilityState={{ selected: saved.some(e => e.id === event.id), disabled: !ready }}
        accessibilityRole="button"
        accessibilityLabel={copy(
          saved.some((e) => e.id === event.id)
            ? "eventSheet.removeFavorite"
            : "eventSheet.addFavorite",
        )}
        onPress={() => user ? toggleSaved(query.data!) : signIn()}
        style={s.icon}
      >
        <AnimatedBookmark
          size={16}
          color="white"
          selected={saved.some(e => e.id === event.id)}
        />
      </GlassPressable>
      <GlassPressable fallback={Pressable}
        testID="event-share"
        accessibilityRole="button"
        accessibilityLabel={copy("eventSheet.share")}
        onPress={() => void share()}
        style={s.icon}
      >
        <ActionIcon name="share" size={16} color="white" />
      </GlassPressable>
      <UIActionButton
        testID="event-continue"
        accessibilityRole="button"
        disabled={!canBuy || query.isError || buying}
        onPress={() => void purchase()}
        style={[
          s.purchase,
          (!canBuy || query.isError || buying) && { opacity: 0.4 },
        ]}
      >
        <TicketIcon size={16} color="white" />
        <Text numberOfLines={2} style={{ fontSize: 14, fontWeight: "600", color: "white", flexShrink: 1, textAlign: "center" }}>
          {buying ? copy("checkout.checkingTicketAvailability") : ownEvent ? copy("eventPage.cannotBuyOwn") : ended
            ? copy("eventSheet.eventCompleted")
            : external
              ? copy("eventSheet.externalTickets")
              : totals?.count
                ? freeSelection ? copy("checkout.bookFree") : copy("eventSheet.continue", {
                    count: totals.count,
                    total: formatRon(total),
                  })
                : copy("eventSheet.selectTickets")}
        </Text>
      </UIActionButton>
    </GlassButtonGroup>
  ) : null;
  const content = (
    <View
      testID="event-sheet"
      style={[
        s.sheet,
        !isSheet && s.page,
      ]}
    >
      {!isSheet && (
        <View
          style={{
            position:'absolute', top:safe.top+12, left:20, zIndex:10,
          }}
        >
          <GlassPressable fallback={Pressable}
            testID="event-page-back"
            accessibilityRole="button"
            accessibilityLabel={copy("common.back")}
            onPress={close}
            style={s.icon}
          >
            <ActionIcon name="back" color="white" size={20} />
          </GlassPressable>
        </View>
      )}
      {!event || missing ? (
        <View style={{ flex: 1 }}>
          {query.isPending ? (
            <Loading />
          ) : (
            <Feedback
              title={
                missing ? copy("common.noEvents") : copy("feedback.loadFailed")
              }
              retry={missing ? undefined : () => void query.refetch()}
            />
          )}
        </View>
      ) : (
        <>
          <ContentScroll
            {...(nativeSheet ? { enableFooterMarginAdjustment: true } : {})}
            keyboardShouldPersistTaps="handled"
            testID="event-content"
            style={{ flex: 1 }}
            contentContainerStyle={{ paddingBottom: 32 }}
            showsVerticalScrollIndicator={false}
          >
            <View testID="event-hero" style={[s.hero, !isSheet && { height: Math.max(340, Math.min(440, height * 0.48)) }]}>
              {(!isSheet || event.bannerUrl) && (
                <EventImage
                  uri={event.bannerUrl}
                  style={StyleSheet.absoluteFill}
                />
              )}
              <LinearGradient
                colors={["#00000066", "transparent", "#000000f2"]}
                style={StyleSheet.absoluteFill}
              />
              <LinearGradient
                colors={["transparent", "#00000066", "#000000f2"]}
                style={StyleSheet.absoluteFill}
              />
              <View style={[s.badges, !isSheet && {top:safe.top+18,left:80,justifyContent:'flex-end'}]}>
                <View
                  style={[
                    s.badge,
                    isLive(event, now) && {
                      backgroundColor: "#ef444433",
                      borderColor: "#ef444466",
                    },
                  ]}
                >
                  {!isLive(event, now) && !ended && (
                    <CalendarDays size={14} color={colors.accent} />
                  )}
                  <Text
                    style={{
                      color: isLive(event, now) ? "#f87171" : "white",
                      fontSize: 11,
                      fontWeight: "600",
                    }}
                  >
                    {ended
                      ? copy("eventSheet.eventCompleted")
                      : isLive(event, now)
                        ? "● " + copy("common.liveNow").toUpperCase()
                        : formatDate(event.startTime, language, true)}
                  </Text>
                </View>
              </View>
              <View style={s.heroText}>
                <Text style={s.category}>{event.category}</Text>
                <Text style={[s.title,!isSheet && s.pageTitle]}>{event.title}</Text>
                <Pressable
                  accessibilityRole="button"
                  onPress={() =>
                    navigation.navigate('PublicProfile', { id: event.organizerId })
                  }
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 10,
                    marginTop: 10,
                  }}
                >
                  <View style={s.avatar}>
                    {organizer.data?.avatarUrl ? (
                      <EventImage
                        uri={organizer.data.avatarUrl}
                        style={StyleSheet.absoluteFill}
                      />
                    ) : (
                      <UserRound size={14} color="#ffffffb3" />
                    )}
                  </View>
                  <Text style={{ color: "#a1a1aa", fontSize: 12 }}>
                    {copy("eventPage.organizedBy")}
                  </Text>
                  <Text
                    style={{
                      color: "white",
                      fontSize: 12,
                      fontWeight: "600",
                      flexShrink: 1,
                    }}
                  >
                    {organizer.data?.organizerName ||
                      organizer.data?.username ||
                      copy("eventSheet.organizer")}
                  </Text>
                  {organizer.data?.organizerVerified && (
                    <BadgeCheck size={14} color={colors.accent} />
                  )}
                </Pressable>
              </View>
            </View>
            <View style={s.content}>
              {event.locationDisputed && <Text style={{color:colors.muted}}>{language==='ro'?'Locația este în curs de verificare.':'The venue is being verified.'}</Text>}
              {event.venueId && !event.locationDisputed && <Pressable accessibilityRole="link" style={{minHeight:44,justifyContent:'center'}} onPress={()=>navigation.navigate('Clubs',{id:event.venueId})}>
                <Text style={{color:colors.accent,fontWeight:'600'}}>{language==='ro'?'Vezi clubul':'View club'} · {event.locationName}</Text>
              </Pressable>}
              {directions && !isSheet && <Pressable testID="event-page-location" accessibilityRole="link"
                onPress={() => void link.open(directions)}
                style={{flexDirection:'row',gap:10,alignItems:'center',minHeight:44}}>
                <MapPin color={colors.accent} size={18}/><Text style={{flex:1,color:colors.text,fontSize:14,lineHeight:21}}>{language === 'ro' ? 'Navighează' : 'Directions'} · {event.locationName} · {event.city}</Text>
              </Pressable>}
              {query.isError && (
                <Feedback
                  compact
                  title={copy("feedback.loadFailed")}
                  retry={() => void query.refetch()}
                />
              )}
              <EventSocial eventId={event.id} signIn={signIn} />
              <EventAttendees eventId={event.id} compact={isSheet}/>
              <Pressable testID="event-outing" accessibilityRole="button" onPress={()=>navigation.navigate('Groups',{eventId:event.id})} style={{minHeight:44,flexDirection:'row',alignItems:'center',gap:10,alignSelf:'flex-start'}}><UsersRound size={18} color={colors.accent}/><Text style={{color:colors.accent,fontSize:14,fontWeight:'600'}}>{copy('groups.sendTo')}</Text></Pressable>
              {user&&<UIActionButton title={copy('outings.v2.friendsTickets')} tone="ghost" onPress={()=>setFriendPurchase(true)}/>}
              <View>
                <Text style={s.heading}>{copy("eventSheet.about")}</Text>
                <Text style={s.description}>
                  {event.description || copy("eventSheet.noDescription")}
                </Text>
              </View>
              <OrganizerUpdates id={event.id} kind="events" openEvent={() => {}} />
              <Pressable testID="event-create-story" accessibilityRole="button" onPress={() => setStoryOpen(true)} style={{ minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 10, alignSelf: 'flex-start' }}><Share2 size={17} color={colors.accent} /><Text style={{ color: colors.accent, fontSize: 13, fontWeight: '600' }}>{copy('eventStory.open')}</Text></Pressable>
              {!!event.lineup.length && (
                <View style={{ gap: 16 }}>
                  <Text style={s.heading}>{copy("lineup.title")}</Text>
                  {event.lineup.map((artist) => (
                    <View
                      key={artist.id}
                      style={{
                        flexDirection: "row",
                        gap: 12,
                        alignItems: "center",
                      }}
                    >
                      <EventImage
                        uri={artist.imageUrl}
                        style={{ height: 48, width: 48, borderRadius: 24 }}
                      />
                      <View style={{ flex: 1 }}>
                        <Text
                          style={{
                            color: "white",
                            fontSize: 14,
                            fontWeight: "600",
                          }}
                        >
                          {artist.name}
                        </Text>
                        {artist.isHeadliner && <Text style={{ color: colors.accent, fontSize: 10, marginTop: 3 }}>Headliner</Text>}
                        {!!artist.stage && <Text style={{ color: colors.muted, fontSize: 12 }}>{artist.stage}</Text>}
                        {!!artist.performanceTime && (
                          <Text style={{ fontSize: 12, color: colors.muted }}>
                            {artist.performanceTime}
                          </Text>
                        )}
                      </View>
                      {!!artist.spotifyUrl && <Pressable accessibilityRole="link" accessibilityLabel={artist.name + ' · Spotify'} onPress={() => void link.open(artist.spotifyUrl!)} style={{ padding: 8 }}><Music2 size={18} color={colors.accent}/></Pressable>}
                    </View>
                  ))}
                </View>
              )}
              {!!event.accessStartsAt && !!event.accessEndsAt && <View style={{gap:6}}>
                <Text style={s.heading}>{copy("studioFlow.editor.program")}</Text>
                <Text style={{color:colors.text,fontSize:15}}>{accessHours(event,language)} · {copy("studioFlow.editor.zone")}</Text>
                {!!event.program?.sessions.length && <Text style={{color:colors.muted}}>{copy("studioFlow.editor.sessionLimits")}</Text>}
              </View>}
              {!!event.program?.sessions.length && (
                <View testID="event-program" style={{gap:12}}>
                  <Text style={s.heading}>{copy("eventProgram.title")}</Text>
                  {publicProgram(event,language,copy,new Date(now)).map(session=><View key={session.id} style={{gap:4}}>
                    <Text style={{color:colors.text,fontWeight:"600",fontSize:15}}>{session.label}</Text>
                    {!!session.note&&<Text style={{color:colors.muted,fontSize:14}}>{session.note}</Text>}
                    {!!session.tickets&&<Text style={{color:colors.muted,fontSize:14}}>{session.tickets}</Text>}
                  </View>)}
                  {event.ticketTypes.some(tier=>tier.sessionIds?.length)&&<Text style={{color:colors.muted,fontSize:14}}>{copy("eventProgram.passes")}</Text>}
                </View>
              )}
              {!external && (!!event.ticketTypes.length || !!event.hasLockedTickets) && (
                <View style={{ gap: 10 }}>
                  <Text style={[s.heading, { marginBottom: 2 }]}>
                    {copy("eventSheet.tickets")}
                  </Text>
                  <EventTicketPicker event={event} quantities={quantities} now={now} disabled={buying||ownEvent}
                    onGroups={(id,delta)=>{if(!pending.current)setQuantities(current=>changeGroups(event.ticketTypes,current,id,(current[groupKey(id)]??0)+delta,now));}}
                    onStep={(id,delta)=>{if(!pending.current){haptic('selection');setQuantities(current=>changeTicketQuantity(event.ticketTypes,current,id,(current[id]??0)+delta,now));}}}/>
                  {event.hasLockedTickets && !ownEvent && !ended && !buying && query.data &&
                    <UnlockTickets key={event.id+":"+user?.id} event={query.data} sheet={nativeSheet}
                      onUnlock={grant=>setUnlocked(current=>[...current.filter(row=>row.ticket.id!==grant.ticket.id && row.expires>Date.now()),grant])}/>}
                </View>
              )}
              {purchaseError && <Feedback compact title={copy(purchaseError)} />}
              {(shareError || link.error) && (
                <Feedback
                  compact
                  title={copy(
                    shareError
                      ? "feedback.shareFailed"
                      : "feedback.actionFailed",
                  )}
                />
              )}
            </View>
          </ContentScroll>
          {!nativeSheet && footer}
        </>
      )}
    </View>
  );
  return <View style={{ flex: 1 }}>{isSheet ? (
    <AppSheet open embedded edgeToEdge surfaceVariant="event-details" footer={nativeSheet ? footer : undefined} label={copy("common.close")} onClose={close}>
      {content}
    </AppSheet>
  ) : (
    content
  )}<ToastHost bottom={92} />{storyOpen && query.data && <EventStory key={query.data.id} event={query.data} onClose={() => setStoryOpen(false)} />}{friendPurchase&&event&&user&&<PlanTicketRecipients eventId={event.id} friendsOnly actor={user.id} draftRef={friendRecipientDraft} onClose={()=>setFriendPurchase(false)}/>}<PurchaseSuccessHost eventId={route.params.id} /></View>;
}
const s = StyleSheet.create({
  page: { borderTopLeftRadius:0,borderTopRightRadius:0,width:'100%',maxWidth:760,alignSelf:'center' },
  pageTitle: {fontSize:30,lineHeight:36,letterSpacing:-0.8},
  sheet: {
    flex: 1,
    backgroundColor: "#000",
    borderTopLeftRadius: 30,
    borderTopRightRadius: 30,
    overflow: "hidden",
  },
  handle: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    height: 32,
    alignItems: "center",
    justifyContent: "center",
    zIndex: 5,
  },
  hero: { height: 256, backgroundColor: "#0a0a0a" },
  badges: {
    position: "absolute",
    left: 16,
    right: 16,
    top: 40,
    flexDirection: "row",
  },
  badge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 99,
    borderWidth: 1,
    borderColor: "#ffffff26",
    backgroundColor: "#00000066",
  },
  heroText: { position: "absolute", bottom: 0, left: 0, right: 0, padding: 20 },
  category: {
    fontSize: 12,
    fontWeight: "600",
    letterSpacing: 0.6,
    color: colors.accent,
  },
  title: {
    fontSize: 24,
    fontWeight: "700",
    letterSpacing: -0.6,
    lineHeight: 30,
    color: "white",
    marginTop: 4,
  },
  avatar: {
    height: 28,
    width: 28,
    borderRadius: 14,
    overflow: "hidden",
    borderWidth: 1,
    borderColor: "#ffffff33",
    backgroundColor: "#ffffff1a",
    alignItems: "center",
    justifyContent: "center",
  },
  content: { paddingHorizontal: 20, paddingTop: 20, gap: 24 },
  heading: { fontSize: 14, fontWeight: "600", color: colors.text },
  description: { fontSize: 14, lineHeight: 23, color: "#d4d4d8", marginTop: 8 },
  social: {
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: "#ffffff1a",
    paddingVertical: 16,
    gap: 12,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    flexWrap: "wrap",
  },
  signIn: {
    height: 36,
    justifyContent: "center",
    paddingHorizontal: 12,
    borderWidth: 1,
    borderColor: "#ffffff26",
    borderRadius: 99,
  },
  tier: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: "#ffffff1a",
    backgroundColor: "#ffffff08",
    padding: 16,
  },
  radio: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 2,
    borderColor: "#ffffff4d",
    alignItems: "center",
    justifyContent: "center",
  },
  footer: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 28,
    backgroundColor: "black",
  },
  icon: {
    height: 44,
    width: 44,
    borderRadius: 22,
    backgroundColor: "#ffffff0d",
    borderWidth: 1,
    borderColor: "#ffffff1a",
    alignItems: "center",
    justifyContent: "center",
  },
  purchase: {
    height: 44,
    flex: 1,
    minWidth: 0,
    paddingHorizontal: 12,
    borderRadius: 99,
    backgroundColor: colors.accent,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
});
