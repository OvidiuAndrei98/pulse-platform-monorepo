import React, {useEffect, useMemo, useRef, useState} from 'react';
import {Platform, ScrollView, StyleSheet, View, useWindowDimensions} from 'react-native';
import {useIsFocused,useNavigation} from '@react-navigation/native';
import {usePageInsets} from '../ui/usePageInsets';
import {SquarePen, UsersRound} from 'lucide-react-native';
import {conversationTitle,friendsInboxGroups} from '@packages/app-core/social/groupPresentation';
import {friendsAlerts,isFriendsInboxEmpty,shouldOfferFriendsProposal,singleFriendsGroup,type FriendsOuting} from '@packages/app-core/social/friendsOutings';
import {useAuth} from '../auth/AuthProvider';
import {usePreferences} from '../usePreferences';
import {useGroups} from '../groups/useGroups';
import {GroupActionSheet} from '../groups/GroupActionSheet';
import {ConversationRow} from '../groups/GroupContent';
import {OutingAction as ActionButton} from '../outings/OutingPrimitives';
import {GlassPressable} from '../ui/GlassPressable';
import {Text} from '../ui/Text';
import {Feedback, Loading} from '../ui/common';
import {colors, tokens} from '../ui/theme';
import {useNavbarScroll} from '../navigation/useNavbarScroll';
import {openAccountPage} from '../navigation/accountNavigation';
import {iosTabBarBottom, tabBarBottom, tabBarHeight} from '../navigation/tabCapsuleGeometry';
import {FriendsListSheet} from './components';
import {useSocial} from './useSocial';
import {FriendsProposal,FriendsStarter,OutingHighlight} from './FriendsHighlights';
import {hideFriendsPrompt,isFriendsPromptHidden} from './friendsPrompt';


export function FriendsHome({manage = false}: {manage?: boolean} = {}) {
  const {user} = useAuth('account');
  return <FriendsContent key={user?.id ?? 'guest'} manage={manage} />;
}

function FriendsContent({manage}: {manage:boolean}) {
  const {user, ready} = useAuth('account');
  const {copy} = usePreferences('copy');
  const page = usePageInsets();
  const {fontScale} = useWindowDimensions();
  const navigation = useNavigation<any>();
  const social = useSocial({includeFeed:false}), plans = useGroups(undefined,undefined,true), scroll = useNavbarScroll();
  const [sheet, setSheet] = useState<'friends' | 'outings' | 'chooseGroup' | null>(manage ? 'friends' : null);
  const [closing,setClosing]=useState(false),[dismissed,setDismissed]=useState<boolean>();
  const pendingNavigation=useRef<(() => void) | undefined>(undefined);
  const focused=useIsFocused();
  const leaving = useRef(false);
  useEffect(() => navigation.addListener('focus', () => {leaving.current = false;}), [navigation]);
  useEffect(()=>{
    if(!focused||!user?.id)return;
    let active=true;void isFriendsPromptHidden(user.id).then(value=>{if(active)setDismissed(value)});
    return ()=>{active=false};
  },[focused,user?.id]);
  const jump = (screen: string, params?: object) => {
    if (leaving.current || !navigation.isFocused()) return;
    leaving.current = true;
    navigation.navigate(screen, params);
  };
  const openFeed = () => jump('Tabs', {screen: 'Feed'});
  const createGroup = () => jump('Groups', {new: true});
  const organizer = user?.role === 'organizer';

  const preview = useMemo(() => friendsInboxGroups(plans.groups), [plans.groups]);
  const waitingForGroups = !plans.hasLoadedList;
  const summary=plans.friendsSummary,next=summary.items[0];
  const now=plans.store.now(), alerts=friendsAlerts(summary.alerts);
  const inboxEmpty=!!user&&ready&&!organizer&&isFriendsInboxEmpty(preview.length,plans.hasLoadedList,plans.groupsHasMore,plans.listError,!!next);
  const accepted=preview.filter(group=>group.status==='accepted');
  const single=singleFriendsGroup(plans);
  const withoutFriends=social.friends.isSuccess&&social.friends.data.length===0;
  const propose=shouldOfferFriendsProposal(preview.length,accepted.length,plans.hasLoadedList&&!plans.groupsHasMore&&!plans.listError&&summary.loaded&&!summary.error&&dismissed!==undefined,!!next,dismissed===true);
  const dismiss=()=>{if(user){setDismissed(true);void hideFriendsPrompt(user.id)}};
  const openOuting=(item:FriendsOuting)=>jump('GroupOuting',{groupId:item.groupId,planId:item.outingId});
  const openPicker=(groupId:string)=>jump('GroupEventPicker',{groupId,fromFriends:true});
  const closeSheet=(action?:()=>void)=>{if(closing)return;pendingNavigation.current=action;setClosing(true)};
  const finishSheet=()=>{setSheet(null);setClosing(false);const action=pendingNavigation.current;pendingNavigation.current=undefined;action?.()};
  const friendRequests = social.requests.data?.length ?? 0;
  const friendListLabel = [copy('friendsHub.manage'), friendRequests ? copy('friendsHub.requests', {count: friendRequests}) : ''].filter(Boolean).join(', ');
  const bottom = tabBarHeight + Math.max(page.bottom, Platform.OS === 'ios' ? iosTabBarBottom(page.bottom) : tabBarBottom) + tokens.spacing.md;
  return <View testID="friends-hub" style={s.root}>
    <ScrollView testID="friends-scroll" {...scroll} contentContainerStyle={[s.page, inboxEmpty&&s.emptyPage, {paddingTop: page.top, paddingHorizontal: page.gutter, paddingBottom: bottom}]} contentInsetAdjustmentBehavior="never">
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
          {alerts.length>0&&<View style={s.section} testID="friends-private-alerts">
            {alerts.map(alert=><ActionButton key={alert.key} title={copy(alert.label)} tone="ghost" size="compact"
              onPress={()=>openAccountPage(navigation,alert.orders?'Orders':'Tickets')}/>)}
          </View>}
          {!summary.loaded&&!summary.error&&!waitingForGroups&&accepted.length>0&&<SectionPlaceholder/>}
          {!!next&&user&&<View style={s.section} testID="friends-next-outing">
            <View style={s.sectionHead}><Text accessibilityRole="header" style={s.sectionTitle}>{copy('friendsHub.nextOuting')}</Text>
              {(summary.hasMore||summary.items.length>1)&&<ActionButton testID="friends-see-all-outings" title={copy('friendsHub.seeAll')} tone="ghost" size="compact" onPress={()=>setSheet('outings')}/>}
            </View>
            <OutingHighlight item={next} actor={user.id} now={now} open={()=>openOuting(next)}/>
          </View>}
          {summary.error&&!inboxEmpty&&(!waitingForGroups||next)&&<Feedback compact title={copy('friendsHub.couldntLoadOutings')} retry={()=>void plans.store.loadFriendsOutings()}/>}
          {inboxEmpty?<FriendsStarter withoutFriends={withoutFriends} open={withoutFriends?()=>jump('Search'):createGroup}/>:<View style={s.section}>
            {waitingForGroups ? (plans.listError ? <Feedback title={copy(plans.listError)} retry={() => void plans.store.load()} /> : <SectionPlaceholder />)
              : preview.length > 0 ? <>{!single&&<Text testID="friends-conversations-title" accessibilityRole="header" style={s.sectionTitle}>{copy('friendsHub.conversations')}</Text>}<View testID="friends-conversations">
                {preview.map((group, index) => <React.Fragment key={group.id}>
                  {index > 0 && <View style={s.divider} />}
                  <ConversationRow group={group} overview multiline={fontScale > 1.3} onPress={() => jump('FriendGroup', {id: group.id})} />
                </React.Fragment>)}
                {plans.groupsHasMore && <ActionButton title={copy('feed.loadMore')} disabled={plans.groupsLoadingMore}
                  tone="ghost" onPress={() => void plans.store.loadMoreGroups()} />}
              </View></> : null}
            {!waitingForGroups&&plans.listError&&<Feedback compact title={copy(plans.listError)} retry={()=>void plans.store.load()}/>}
          </View>}
          {single ? summary.loaded&&!summary.error&&!next&&<FriendsProposal group={conversationTitle(single,user.id,true)}
            open={()=>jump('GroupNewOuting',{groupId:single.id})}/>
            : propose&&<FriendsProposal open={()=>accepted.length===1?openPicker(accepted[0]!.id):setSheet('chooseGroup')} dismiss={dismiss}/>}
        </>}
    </ScrollView>
    {sheet === 'friends' && user && !organizer && <FriendsListSheet social={social} close={() => {
        setSheet(null);
        if (manage) navigation.replace('FriendsHome');
      }} openProfile={id => {setSheet(null); jump('PublicProfile', {id});}} />}
    {(sheet==='outings'||sheet==='chooseGroup')&&ready&&user&&!organizer&&<GroupActionSheet
      title={copy(sheet==='outings'?'friendsHub.outings':'friendsHub.chooseGroup')}
      testID={sheet==='outings'?'friends-outings-sheet':'friends-proposal-groups'} closing={closing}
      onRequestClose={()=>closeSheet()} onDismiss={finishSheet}>
        {sheet==='outings'?<>
          {summary.items.map(item=><OutingHighlight key={item.groupId+'/'+item.outingId} item={item} actor={user.id} now={now} compact open={()=>closeSheet(()=>openOuting(item))}/>)}
          {summary.hasMore&&<ActionButton title={copy('feed.loadMore')} tone="ghost" disabled={summary.loadingMore} onPress={()=>void plans.store.loadMoreFriendsOutings()}/>}
          {summary.error&&<Feedback compact title={copy('friendsHub.couldntLoadOutings')} retry={()=>void plans.store.loadFriendsOutings()}/>}
          {!summary.loaded&&!summary.error&&<SectionPlaceholder/>}
          {summary.loaded&&!summary.items.length&&!summary.error&&<Text style={s.muted}>{copy('outings.empty')}</Text>}
        </>:accepted.map(group=><ConversationRow key={group.id} group={group} testID={'friends-proposal-group-'+group.id} onPress={()=>closeSheet(()=>openPicker(group.id))}/>)}
      </GroupActionSheet>}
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
  page: {gap: tokens.layout.sectionGap, maxWidth: 760, width: '100%', alignSelf: 'center'},
  emptyPage: {flexGrow: 1},
  header: {flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: tokens.spacing.sm},
  headerActions: {flexDirection: 'row', gap: tokens.spacing.sm, marginStart: 'auto'},
  title: {fontSize: 32, lineHeight: 39, letterSpacing: -1, color: colors.text, fontWeight: '700', flexShrink: 1, maxWidth: '100%'},
  circle: {width: 44, height: 44, borderRadius: 22, justifyContent: 'center', alignItems: 'center', backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.line},
  requestDot: {position: 'absolute', width: 7, height: 7, borderRadius: 4, top: 8, end: 8, backgroundColor: colors.accent},
  section: {gap: tokens.spacing.sm},
  sectionHead:{flexDirection:'row',justifyContent:'space-between',alignItems:'center',gap:8},
  sectionTitle:{color:colors.text,fontSize:18,fontWeight:'600',flexShrink:1},
  divider: {marginStart: 44 + tokens.spacing.md, height: StyleSheet.hairlineWidth, backgroundColor: colors.line},
  muted: {fontSize: 13, lineHeight: 19, color: colors.muted, flexShrink: 1},
  accountNotice: {padding: tokens.spacing.lg, borderRadius: tokens.radius.overlay, backgroundColor: colors.surface, gap: tokens.spacing.md},
  placeholderGroup: {minHeight: 76, flexDirection: 'row', alignItems: 'center', gap: tokens.spacing.md},
  placeholderAvatar: {width: 44, height: 44, borderRadius: 22, backgroundColor: colors.surface},
  placeholderText: {flex: 1, gap: tokens.spacing.sm},
  placeholderLine: {width: '55%', height: 12, borderRadius: 6, backgroundColor: colors.raised},
  shortLine: {width: '35%'},
});
