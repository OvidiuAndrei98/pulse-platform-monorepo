import React, {useEffect, useMemo, useRef, useState} from 'react';
import {Platform, ScrollView, StyleSheet, View, useWindowDimensions} from 'react-native';
import {useNavigation} from '@react-navigation/native';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {SquarePen, UsersRound} from 'lucide-react-native';
import {friendsInboxGroups} from '@packages/app-core/social/groupPresentation';
import {useAuth} from '../auth/AuthProvider';
import {usePreferences} from '../usePreferences';
import {useGroups} from '../groups/useGroups';
import {ConversationRow} from '../groups/GroupContent';
import {OutingAction as ActionButton} from '../outings/OutingPrimitives';
import {GlassPressable} from '../ui/GlassPressable';
import {Text} from '../ui/Text';
import {Feedback, Loading} from '../ui/common';
import {colors, screenPadding, tokens} from '../ui/theme';
import {useNavbarScroll} from '../navigation/useNavbarScroll';
import {iosTabBarBottom, tabBarBottom, tabBarHeight} from '../navigation/tabCapsuleGeometry';
import {FriendsListSheet} from './components';
import {useSocial} from './useSocial';


export function FriendsHome() {
  const {user} = useAuth('account');
  return <FriendsContent key={user?.id ?? 'guest'} />;
}

function FriendsContent() {
  const {user, ready} = useAuth('account');
  const {copy} = usePreferences('copy');
  const safe = useSafeAreaInsets();
  const {fontScale} = useWindowDimensions();
  const navigation = useNavigation<any>();
  const social = useSocial({includeFeed:false}), plans = useGroups(), scroll = useNavbarScroll();
  const [sheet, setSheet] = useState<'friends' | null>(null);
  const leaving = useRef(false);
  useEffect(() => navigation.addListener('focus', () => {leaving.current = false;}), [navigation]);
  const jump = (screen: string, params?: object) => {
    if (leaving.current || !navigation.isFocused()) return;
    leaving.current = true;
    navigation.navigate(screen, params);
  };
  const openFeed = () => jump('Tabs', {screen: 'Feed'});
  const createGroup = () => jump('Groups', {new: true});
  const organizer = user?.role === 'organizer';

  const preview = useMemo(() => friendsInboxGroups(plans.groups), [plans.groups]);
  const waitingForGroups = !plans.hasLoadedList && preview.length === 0;
  const friendRequests = social.requests.data?.length ?? 0;
  const friendListLabel = [copy('friendsHub.manage'), friendRequests ? copy('friendsHub.requests', {count: friendRequests}) : ''].filter(Boolean).join(', ');
  const bottom = tabBarHeight + Math.max(safe.bottom, Platform.OS === 'ios' ? iosTabBarBottom(safe.bottom) : tabBarBottom) + tokens.spacing.md;
  return <View testID="friends-hub" style={s.root}>
    <ScrollView testID="friends-scroll" {...scroll} contentContainerStyle={[s.page, {paddingTop: Math.max(28, safe.top), paddingBottom: bottom}]} contentInsetAdjustmentBehavior="never">
      <View style={s.header}>
        <Text accessibilityRole="header" style={s.title}>{copy('friendsHub.title')}</Text>
        {user && !organizer && <View style={s.headerActions}>
          <GlassPressable testID="friends-manage" accessibilityRole="button" accessibilityLabel={friendListLabel} onPress={() => setSheet('friends')} style={s.circle}>
            <UsersRound size={21} color={colors.text} />
            {friendRequests > 0 && <View style={s.requestDot} pointerEvents="none" />}
          </GlassPressable>
          <GlassPressable testID="friends-new-plan" accessibilityRole="button" accessibilityLabel={copy('groups.create')} onPress={createGroup} style={s.circle}>
            <SquarePen size={21} color={colors.accent} />
          </GlassPressable>
        </View>}
      </View>
      {!ready ? <Loading /> : !user ? <View style={s.accountNotice}><Text style={s.muted}>{copy('friendsHub.guestHint')}</Text><ActionButton title={copy('social.signIn')} onPress={() => jump('Auth', {returnTab: 'Friends'})} /></View>
        : organizer ? <View style={s.accountNotice}><Text style={s.muted}>{copy('friendsHub.organizer')}</Text><ActionButton title={copy('nav.feed')} onPress={openFeed} /></View> : <>
          <View style={s.section}>
            {waitingForGroups ? (plans.listError ? <Feedback title={copy(plans.listError)} retry={() => void plans.store.load()} /> : <SectionPlaceholder />)
              : preview.length > 0 ? <View testID="friends-conversations">
                {preview.map((group, index) => <React.Fragment key={group.id}>
                  {index > 0 && <View style={s.divider} />}
                  <ConversationRow group={group} overview multiline={fontScale > 1.3} onPress={() => jump('FriendGroup', {id: group.id})} />
                </React.Fragment>)}
                {plans.groupsHasMore && <ActionButton title={copy('feed.loadMore')} disabled={plans.groupsLoadingMore}
                  tone="ghost" onPress={() => void plans.store.loadMoreGroups()} />}
              </View> : <View style={s.empty}>
                <Text style={s.muted}>{copy('friendsHub.groupsEmpty')}</Text>
                <ActionButton testID="friends-create-empty" title={copy('groups.create')} size="compact" style={s.emptyAction} onPress={createGroup} />
              </View>}
          </View>
        </>}
    </ScrollView>
    {sheet === 'friends' && user && !organizer && <FriendsListSheet social={social} close={() => setSheet(null)}
      openProfile={id => jump('PublicProfile', {id})} manage={() => {setSheet(null); jump('FriendsManage');}} />}
  </View>;
}

function SectionPlaceholder() {
  const {copy} = usePreferences('copy');
  return <View testID="friends-groups-loading" accessible accessibilityLabel={copy('common.loading')} accessibilityState={{busy: true}}>
    <View style={s.placeholderGroup}><View style={s.placeholderAvatar} /><View style={s.placeholderText}><View style={s.placeholderLine} /><View style={[s.placeholderLine, s.shortLine]} /></View></View>
  </View>;
}
const s = StyleSheet.create({
  root: {flex: 1, backgroundColor: colors.bg},
  page: {paddingHorizontal: screenPadding, gap: 28, maxWidth: 760, width: '100%', alignSelf: 'center'},
  header: {flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: tokens.spacing.sm},
  headerActions: {flexDirection: 'row', gap: tokens.spacing.sm, marginStart: 'auto'},
  title: {fontSize: 32, lineHeight: 39, letterSpacing: -1, color: colors.text, fontWeight: '700', flexShrink: 1, maxWidth: '100%'},
  circle: {width: 44, height: 44, borderRadius: 22, justifyContent: 'center', alignItems: 'center', backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.line},
  requestDot: {position: 'absolute', width: 7, height: 7, borderRadius: 4, top: 8, end: 8, backgroundColor: colors.accent},
  section: {gap: tokens.spacing.md},
  divider: {marginStart: 44 + tokens.spacing.md, height: StyleSheet.hairlineWidth, backgroundColor: colors.line},
  muted: {fontSize: 13, lineHeight: 19, color: colors.muted, flexShrink: 1},
  empty: {gap: tokens.spacing.sm, paddingVertical: tokens.spacing.xs},
  emptyAction: {alignSelf: 'flex-start', maxWidth: '100%'},
  accountNotice: {padding: tokens.spacing.lg, borderRadius: tokens.radius.overlay, backgroundColor: colors.surface, gap: tokens.spacing.md},
  placeholderGroup: {minHeight: 76, flexDirection: 'row', alignItems: 'center', gap: tokens.spacing.md},
  placeholderAvatar: {width: 44, height: 44, borderRadius: 22, backgroundColor: colors.surface},
  placeholderText: {flex: 1, gap: tokens.spacing.sm},
  placeholderLine: {width: '55%', height: 12, borderRadius: 6, backgroundColor: colors.raised},
  shortLine: {width: '35%'},
});
