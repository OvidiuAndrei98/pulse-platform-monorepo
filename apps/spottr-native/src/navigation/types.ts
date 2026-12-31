import type { NavigatorScreenParams } from "@react-navigation/native";
export type ProfileParamList = {
  ProfileHome: undefined;
  Dashboard: RootParamList['Dashboard'];
  Admin: RootParamList['Admin'];
  SavedEvents: undefined;
  Tickets: undefined;
  Orders: { orderId?: string } | undefined;
};
export type FriendsParamList = { FriendsHome: undefined; FriendsManage: undefined };
export type HomeShortcut = {
  city: string; kind: 'live' | 'tonight' | 'homeTonight' | 'upcoming' | 'nearby' | 'genre';
  genre?: string; coords?: readonly [number, number]; visit: number;
};
export type TabsParamList = {
  Home: undefined;
  Explore:
    | { category?: string; focusSearch?: boolean; date?: string; home?: HomeShortcut; manualVisit?: number }
    | undefined;
  Friends: NavigatorScreenParams<FriendsParamList> | undefined;
  Feed: undefined;
  Profile: NavigatorScreenParams<ProfileParamList> | undefined;
};
export type RootParamList = {
  [nestedEvent: `NestedEvent:${string}`]: { id: string; presentation?: "sheet" | "page" };
  Tabs: NavigatorScreenParams<TabsParamList>;
  Event: { id: string; presentation?: "sheet" | "page" };
  EventDetails: { id: string; presentation?: "sheet" | "page" };
  Clubs: { id?: string; workspace?: string; tool?: string; object?: string; inbox?: string; from?: "studio" } | undefined;
  Search: undefined;
  Notifications: undefined;
  Groups: {eventId?:string;new?:boolean}|undefined;
  FriendGroup: {id:string};
  GroupOuting: {groupId:string;planId:string;historyMessageId?:string;action?:'move'|'reopen'};
  GroupInfo: {groupId:string};
  GroupOutings: {groupId:string};
  GroupSharedEvents: {groupId:string};
  GroupEventPicker: {groupId:string;planId?:string;selectionSourceKey?:string;date?:string;city?:string;fromFriends?:boolean};
  GroupNewOuting: {groupId:string;pickedEvent?:import('@packages/app-core/outings/model').PlanEvent};
  Tickets: undefined;
  Orders: { orderId?: string } | undefined;
  SavedEvents: undefined;
  PublicProfile: { id: string };
  Legal: { document: 'terms' | 'privacy' };
  SafetyGroup: { eventId: string };
  Outings: { new?:boolean; planId?:string; ticketId?:string; plan?:string; ticket?:string; event?:string; tab?:'plans'|'transfers' } | undefined;
  TicketTransfers: {ticketId?:string;ticket?:string} | undefined;
  Dashboard: { section?: string; eventId?: string; filter?: string; organizerReturn?: 'connect' | 'promotion'; campaignId?: string; returnStatus?: 'complete' | 'refresh' | 'cancelled' } | undefined;
  Scanner: { eventId?: string } | undefined;
  ScannerHistory: {
    eventId: string;
    eventTitle?: string;
    startTime?: string;
    bannerUrl?: string;
    locationName?: string;
    totals?: {totalScanned:number;totalTickets:number};
    initialSection?: 'tickets' | 'history';
    studio?:boolean;
    fromCamera?:boolean;
  };
  Wardrobe: { staff?: boolean } | undefined;
  Admin: { section?: string; organizerId?: string; id?: string } | undefined;
  QuickScanner: { token?: string } | undefined;
  Checkout: { eventId: string; offerRef?: string; ticketTypeId?: string; quantities?: Record<string,number>; outing?: import('@packages/app-core/outings/experience').TicketCheckoutSelection; recipientNames?:string[]; recipientPromo?:import('@packages/app-core/outings/experience').RecipientPromo; recipientActor?:string };
  CheckoutReturn: { eventId: string; sessionId?: string; nativeOrderId?: string; cancelled?: string };
  Auth:
    | {
        mode?: "login" | "register" | "forgot" | "reset";
        token?: string;
        activation?: string;
        returnClubs?: boolean;
        returnTab?: "Home" | "Explore" | "Friends" | "Feed" | "Profile";
        returnEvent?: string;
        returnProfile?: string;
        returnSafetyGroup?: string;
        returnOutings?: boolean;
        returnOutingsEvent?: string;
        returnTicketTransfers?: boolean;
        returnDashboard?: boolean;
        returnDashboardParams?: RootParamList['Dashboard'];
        returnScanner?: boolean;
      }
    | undefined;
};
