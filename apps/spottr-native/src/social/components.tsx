import { AccentPressable } from '../ui/AccentPressable';
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { Image } from 'expo-image';
import { ArrowUpRight, Calendar, Check, ImageIcon, Ticket, UserMinus, X } from 'lucide-react-native';
import { usePreferences } from '../usePreferences';
import { useSocial } from './useSocial';
import type { FeedGroup, Friend } from './data';
import { Text } from '../ui/Text';
import { AppSheet } from '../ui/AppSheet';
import { AppSheetScrollView } from '../ui/AppSheetScrollView';
import { Feedback } from '../ui/common';
import { colors } from '../ui/theme';
import {GroupSearchField} from '../groups/GroupGlassControls';
import { formatDate } from '../data/events';

export function SocialPhoto({ uri, style, contain, initial, initialSize = 12, initialColor = colors.accent }: { uri?: string; style: StyleProp<ViewStyle>; contain?: boolean; initial?: string; initialSize?: number; initialColor?: string }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [uri]);
  return <View style={[{ overflow: 'hidden', alignItems: 'center', justifyContent: 'center', backgroundColor: '#ffffff09' }, style]}>
    {uri && !failed ? <Image source={{ uri }} style={StyleSheet.absoluteFill} contentFit={contain ? 'contain' : 'cover'} draggable={false} onError={() => setFailed(true)} />
      : initial ? <Text style={{ color: initialColor, fontSize: initialSize, fontWeight: '600' }}>{initial.slice(0, 1).toUpperCase()}</Text> : <ImageIcon color="#ff004459" size={24} />}
  </View>;
}
export function FriendIdentity({ friend, open, size = 44, fallback }: { friend: Friend; open: () => void; size?: number; fallback?: string }) {
  return <Pressable accessibilityRole="button" onPress={open} style={s.identity}>
    <SocialPhoto uri={friend.avatarUrl} initial={friend.username} style={{ height: size, width: size, borderRadius: size / 2, borderWidth: 1, borderColor: '#ffffff26' }} />
    <View style={{ flex: 1, minWidth: 0 }}><Text numberOfLines={1} style={s.name}>{friend.username}</Text>
      {!!(friend.bio || fallback) && <Text numberOfLines={1} style={[s.muted, { marginTop: 4 }]}>{friend.bio || fallback}</Text>}</View>
  </Pressable>;
}
export function FriendsListSheet({ social, close, openProfile }: { social: ReturnType<typeof useSocial>; close: () => void; openProfile: (id: string) => void }) {
  const { copy } = usePreferences('copy'), [query, setQuery] = useState('');
  const [confirming, setConfirming] = useState<string>();
  const friends = social.friends.data ?? [], requests = social.requests.data ?? [];
  const matches = friends.filter(friend => friend.username.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()));
  return <AppSheet open onClose={close} label={copy('friends.title')} testID="friends-sheet">
    <View style={{ paddingHorizontal: 20, paddingBottom: 20, paddingTop: 4 }}><Text style={{ color: 'white', fontSize: 24, fontWeight: '700', letterSpacing: -0.8 }}>{copy('friends.title')}</Text>
      <Text style={[s.muted, { marginTop: 8 }]}>{social.friends.isPending ? copy('common.loading') : social.friends.isError && !social.friends.data ? '—' : copy('friends.count', { count: friends.length })}</Text></View>
    <View style={{marginHorizontal:20,marginBottom:16}}><GroupSearchField testID="friends-sheet-search" value={query} onChangeText={value => { setConfirming(undefined); setQuery(value); }} label={copy('friends.searchPlaceholder')} inSheet/></View>
    <AppSheetScrollView testID="friends-sheet-list" keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 28 }}>
      {social.requests.isError && !!social.requests.data && <Feedback compact title={copy('feedback.actionFailed')} retry={() => void social.requests.refetch()} />}
      {social.requests.isPending ? <View style={s.skeleton} /> : social.requests.isError && !social.requests.data ? <Feedback compact title={copy('feedback.actionFailed')} retry={() => void social.requests.refetch()} /> : requests.length > 0 && <View style={{ marginBottom: 24 }}>
        <Text style={[s.muted, { marginBottom: 8 }]}>{copy('feed.friendRequests')}</Text>
        {requests.map(request => <View key={request.id} style={s.request}>
          <FriendIdentity friend={request} open={() => openProfile(request.id)} />
          <AccentPressable fallback={Pressable} testID={'friend-accept-' + request.id} accessibilityRole="button" accessibilityLabel={copy('feed.acceptRequest', { name: request.username })} disabled={!!social.pendingId} onPress={() => void social.respond(request.id, 'accepted', undefined, request.friendRequestId)} style={[s.action, { backgroundColor: colors.accent, opacity: social.pendingId ? 0.4 : 1 }]}>
            {social.pendingId === request.id ? <ActivityIndicator size="small" color="white" /> : <Check size={16} color="white" />}</AccentPressable>
          <Pressable testID={'friend-decline-' + request.id} accessibilityRole="button" accessibilityLabel={copy('feed.declineRequest', { name: request.username })} disabled={!!social.pendingId} onPress={() => void social.respond(request.id, 'declined', undefined, request.friendRequestId)} style={[s.action, { opacity: social.pendingId ? 0.4 : 1 }]}><X size={16} color="white" /></Pressable>
        </View>)}
      </View>}
      {social.error && <Feedback compact title={copy('feedback.actionFailed')} />}
      {social.friends.isError && !!social.friends.data && <Feedback compact title={copy('feedback.actionFailed')} retry={() => void social.friends.refetch()} />}
      {social.friends.isPending ? <View style={[s.skeleton, { height: 112 }]} /> : social.friends.isError && !social.friends.data ? <Feedback compact title={copy('feedback.actionFailed')} retry={() => void social.friends.refetch()} /> : matches.length ? matches.map(friend => <View key={friend.id}>
        <View style={s.friend}>
          <FriendIdentity friend={friend} open={() => openProfile(friend.id)} />
          <Pressable testID={'friend-remove-' + friend.id} accessibilityRole="button"
            accessibilityLabel={copy('friends.remove', {name: friend.username})}
            accessibilityState={{expanded: confirming === friend.id, disabled: !!social.pendingId}}
            disabled={!!social.pendingId} onPress={() => setConfirming(confirming === friend.id ? undefined : friend.id)} style={s.action}>
            <UserMinus size={17} color={colors.muted}/>
          </Pressable>
        </View>
        {confirming === friend.id && <View style={s.confirm}>
          <Text accessibilityLiveRegion="polite" style={s.name}>{copy('friends.confirmRemoval', {name: friend.username})}</Text>
          <View style={s.choices}>
            <Pressable testID="friend-remove-cancel" accessibilityRole="button" disabled={!!social.pendingId}
              onPress={() => setConfirming(undefined)} style={s.choice}><Text style={s.name}>{copy('common.cancel')}</Text></Pressable>
            <Pressable testID="friend-remove-confirm" accessibilityRole="button" disabled={!!social.pendingId}
              onPress={async () => {if (await social.remove(friend.id)) setConfirming(undefined);}} style={s.choice}>
              {social.pendingId === friend.id ? <ActivityIndicator size="small" color="white"/> :
                <Text style={[s.name, {color:'#ff718c'}]}>{copy('friends.confirmAction')}</Text>}
            </Pressable>
          </View>
        </View>}
      </View>) : <Text style={[s.muted, { textAlign: 'center', paddingVertical: 32, fontSize: 14, lineHeight: 24 }]}>{copy(friends.length ? 'friends.noMatch' : 'friends.emptyHint')}</Text>}
    </AppSheetScrollView>
  </AppSheet>;
}
export function FeedCard({ item, openEvent, openProfile }: { item: FeedGroup; openEvent: (id: string) => void; openProfile: (id: string) => void }) {
  const { copy, language } = usePreferences('copy'), actor = item.actors[0];
  if (!actor) return null;
  const name = item.kind === 'friends' ? item.actors.length > 1 ? copy('feed.andOtherFriends', { name: actor.actorUsername, count: item.actors.length - 1 }) : actor.actorUsername : item.organizerName || actor.actorUsername;
  const verb = item.kind === 'update' ? 'feed.publishedUpdate' : item.kind === 'organizer' ? 'feed.publishedEvent' : item.ticketActors.length && item.goingActors.length ? 'feed.gettingReady' : item.ticketActors.length ? 'feed.haveTickets' : 'feed.goingTo';
  return <View style={{borderRadius:24,backgroundColor:colors.raised,padding:16,marginBottom:16}}>
    <View style={{ flexDirection: 'row', gap: 12, paddingBottom: 16, alignItems: 'center' }}>
      <Pressable accessibilityRole="button" accessibilityLabel={copy('feed.viewProfile', { name: actor.actorUsername })} onPress={() => openProfile(actor.actorId)}><SocialPhoto uri={actor.actorAvatarUrl} initial={actor.actorUsername} style={{ height: 40, width: 40, borderRadius: 20, borderWidth: 1, borderColor: '#ffffff26' }} /></Pressable>
      <View style={{ flex: 1, minWidth: 0 }}><Pressable accessibilityRole="button" onPress={() => openProfile(actor.actorId)}><Text numberOfLines={1} style={s.name}>{name}</Text></Pressable><Text style={[s.muted, { lineHeight: 20, marginTop: 2 }]}>{copy(verb)}</Text></View>
      <Text style={{ color: '#ffffff59', fontSize: 11, alignSelf: 'flex-start', paddingTop: 2 }}>{new Date(item.occurredAt).toLocaleDateString(language, { day: 'numeric', month: 'short' })}</Text>
    </View>
    {item.kind === 'update' && !!item.organizerUpdateCaption && <Text style={{ paddingBottom: 16, color: '#ffffffbf', fontSize: 14, lineHeight: 24 }}>{item.organizerUpdateCaption}</Text>}
    <Pressable accessibilityRole="button" accessibilityLabel={copy('feed.viewTickets') + ': ' + item.eventTitle} onPress={() => openEvent(item.eventId)}>
      {item.kind === 'update' && !!item.organizerUpdateImageUrl && <SocialPhoto uri={item.organizerUpdateImageUrl} contain style={{ aspectRatio: 4 / 3, width: '100%', borderRadius: 16, marginBottom: 16 }} />}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14, padding: 0, borderRadius: 16, backgroundColor: 'transparent' }}>
        <SocialPhoto uri={item.eventBannerUrl} style={{ width: 72, height: 92, borderRadius: 14 }} />
        <View style={{ flex: 1, minWidth: 0 }}><View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 8 }}><Calendar size={12} color="#ffffff80" /><Text style={s.muted}>{formatDate(item.eventStartTime, language, false, { year: true, deviceTime: true })}</Text></View>
          <Text style={{ color: 'white', fontSize: 18, fontWeight: '600', lineHeight: 24, letterSpacing: -0.3 }}>{item.eventTitle}</Text>
          {item.kind === 'friends' && <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12, marginTop: 8 }}>{item.ticketActors.length > 0 && <View style={{ flexDirection: 'row', gap: 4, alignItems: 'center' }}><Ticket size={12} color="#ffffff80" /><Text style={{ color: '#ffffff80', fontSize: 11 }}>{copy('feed.withTicket', { count: item.ticketActors.length })}</Text></View>}{item.goingActors.length > 0 && <Text style={{ color: '#ffffff80', fontSize: 11 }}>{copy('feed.going', { count: item.goingActors.length })}</Text>}</View>}
        </View><ArrowUpRight size={16} color="#ffffff66" />
      </View>
    </Pressable>
  </View>;
}
const s = StyleSheet.create({
  identity: { minWidth: 0, flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12 }, name: { color: 'white', fontSize: 16, fontWeight: '600' }, muted: { color: colors.muted, fontSize: 12 },
  request: { flexDirection: 'row', alignItems: 'center', gap: 8, borderRadius: 20, backgroundColor: colors.raised, padding: 14, marginBottom: 8 },
  action: { width: 44, height: 44, borderRadius: 22, backgroundColor: '#ffffff0d', alignItems: 'center', justifyContent: 'center' },
  friend: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight:68, paddingVertical:12 },
  confirm: { padding: 14, gap: 8, backgroundColor: colors.raised, borderRadius: 18, marginBottom: 8 },
  choices: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8 },
  choice: { minHeight: 44, minWidth: 88, flexGrow: 1, alignItems:'center', justifyContent:'center', paddingHorizontal: 10, borderRadius: 22, backgroundColor:'#ffffff0d' },
  skeleton: { height: 56, marginBottom: 20, borderRadius: 12, backgroundColor: '#ffffff0d' },
});
