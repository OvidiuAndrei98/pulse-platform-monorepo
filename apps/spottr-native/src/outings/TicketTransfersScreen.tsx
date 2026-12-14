import React from 'react';
import { ActivityIndicator, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { usePageInsets } from '../ui/usePageInsets';
import { useAuth } from '../auth/AuthProvider';
import { FormScrollView } from '../ui/KeyboardForms';
import { ActionButton } from '../ui/ActionButton';
import { Text } from '../ui/Text';
import { colors } from '../ui/theme';
import { usePreferences } from '../usePreferences';
import { useOutings } from './useOutings';
import { TicketTransfers } from './TicketTransfers';
import { AccountHeader } from '../profile/AccountHeader';

export function TicketTransfersScreen({ticketId}:{ticketId?:string}) {
  const {user}=useAuth('account');return <Transfers key={user?.id??'guest'} ticketId={ticketId}/>;
}
function Transfers({ticketId}:{ticketId?:string}) {
  const model=useOutings('transfers'),{copy}=usePreferences(),navigation=useNavigation<any>(),page=usePageInsets();
  return <View testID="ticket-transfers-page" style={{flex:1,backgroundColor:colors.bg,paddingTop:page.top}}>
    <AccountHeader title={copy('outings.transfers')} onBack={()=>navigation.canGoBack()?navigation.goBack():navigation.navigate('Tabs',{screen:'Profile'})}/>
    <FormScrollView keyboardShouldPersistTaps="handled"
    contentContainerStyle={{paddingHorizontal:page.gutter,paddingTop:16,paddingBottom:page.bottom+36,gap:16,maxWidth:760,width:'100%',alignSelf:'center'}}>
    {!model.user?<ActionButton title={copy('nav.profile')} onPress={()=>navigation.navigate('Auth',{returnTicketTransfers:true})}/>:<>
      {model.error&&<Text accessibilityRole="alert" style={{color:colors.danger}}>{copy(model.error)}</Text>}
      {model.notice&&<Text accessibilityLiveRegion="polite" style={{color:colors.success}}>{copy(model.notice)}</Text>}
      {model.pending?<ActivityIndicator color={colors.accent}/>:<TicketTransfers model={model} initialTicketId={ticketId} onTickets={()=>navigation.navigate('Tickets')}/>}
      <ActionButton title={copy('outings.refresh')} tone="ghost" busy={model.refreshing} disabled={model.working} onPress={()=>void model.store.load()}/>
    </>}
  </FormScrollView></View>;
}
