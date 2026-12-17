import "@typespec/http";
using TypeSpec.Http;
namespace Pulse;
model FriendGroupMember {userId:string;username:string;avatarUrl?:string;status:"pending"|"accepted";membershipId?:string;}
model FriendGroup {
  ...OutingClock;
  primaryOuting?: OutingPlan;
  id:string;name:string;ownerId:string;status:"pending"|"accepted";revision:int64;lastSeq:int64;visibleAfterSeq:int64;joinedAt?:utcDateTime;activityAt?:utcDateTime;unread:int32;muted:boolean;preview:string;previewKind?:"text"|"event"|"outing";previewAuthor?:string;previewDate?:string;previewUpdated?:boolean;members:FriendGroupMember[];outings:OutingPlan[];outingsHasMore:boolean;membershipId?:string;previewContext?:GroupOutingMessageContext;activeOutingCount?:int32;nextOutingDate?:string;sharedEventCount?:int32;sharedEventPosters?:string[];}
model GroupOutingsPage {items:OutingPlan[];hasMore:boolean;}
model FriendsOutingDestination {title:string;imageUrl?:string;startTime:utcDateTime;}
model FriendsOutingSummary {
  ...OutingProjection;
  membershipId?: string; eventId?: string; sessionId?: string;
  revision?: int64; decisionRound?: int32; decisionAt?: utcDateTime;
  confirmedMembers?: FriendGroupMember[];
  groupId:string;outingId:string;groupName:string;members:FriendGroupMember[];outingDate:string;endsAt:utcDateTime;stage:"ongoing"|"upcoming"|"choosing"|"replace_destination";destination?:FriendsOutingDestination;city?:string;location?:string;confirmedCount?:int32;proposalCount?:int32;
 @doc("First available proposals in plan order while choosing. The total is proposalCount.")
 @maxItems(2) proposals?:FriendsOutingDestination[];
 myTicketState?:"unknown"|"none"|"processing"|"offered"|"valid"|"used"|"expired";}
model FriendsOutingAlert {
  groupId:string; outingId:string; eventId:string; sessionId?:string; kind:string;
}
model FriendsOutingPage {
  ...OutingClock;
  alerts?: FriendsOutingAlert[];
  items:FriendsOutingSummary[];hasMore:boolean;}
model SharedGroupEvent {id:string;title:string;imageUrl:string;location:string;city:string;startTime:utcDateTime;endTime:utcDateTime;status:string;program?:EventProgram;}
model GroupOutingMessageContext {
 decisionRound:int32;title:string;city:string;outingDate?:string;candidateDates:string[];chosenEventId?:string;
 source?:"member"|"organizer"; changeId?:string; revision?:int64;
 change?:"cancelled"|"moved"|"time"|"location"|"schedule"|"reopened"|"chosen"|"context";
 startTime?:utcDateTime; endTime?:utcDateTime; location?:string; eventTitle?:string;
 previousAddress?:string; address?:string;
 previousEndTime?:utcDateTime; previousLastEntryAt?:utcDateTime; lastEntryAt?:utcDateTime;
 previousStartTime?:utcDateTime; previousLocation?:string; previousDate?:string; previousCity?:string;
 sessionId?:string; eventDate?:string; eventCity?:string;
 @doc("Only true for the authenticated viewer whose prior response was invalidated.")
 reconfirm?:boolean;
}
model FriendGroupMessage {id:string;requestId:string;seq:int64;senderId:string;username:string;avatarUrl?:string;kind:"text"|"event"|"outing";content:string;eventId?:string;outingId?:string;referenceMessageId?:string;createdAt:utcDateTime;event?:SharedGroupEvent;outingContext?:GroupOutingMessageContext;}
model GroupMessages {items:FriendGroupMessage[];references?:FriendGroupMessage[];hasMore:boolean;revision:int64;}
model CreateFriendGroup {requestId:string;name:string;friendIds:string[];eventId?:string;}
model FriendGroupAction {actorMembershipId?:string;action:"accept"|"decline"|"rename"|"invite"|"transfer-admin"|"leave"|"remove"|"mute"|"read";userId?:string;name?:string;muted?:boolean;seq?:int64;membershipId?:string;}
model SendGroupMessage {membershipId?:string;requestId:string;content:string;eventId?:string;}
model CreateGroupOuting {predecessorId?:string;predecessorRevision?:int64;proposalOnly?:boolean;requestId:string;title?:string;city?:string;date?:string;dates?:string[];eventId?:string;sourceMessageId?:string;sessionId?:string;membershipId?:string;}
model OutingAttendance {answer:OutingAnswer|"unanswered";decisionRound:int32;membershipId?:string;requestId?:string;}
model UpdateOutingContext {decisionRound?:int32;membershipId?:string;revision:int64;city:string;date?:string;dates?:string[];title?:string;confirmImpact?:boolean;}
model OutingContextImpact {availabilityResponses:int32;eventPreferences:int32;attendanceResponses:int32;proposalsKept:int32;proposalsIncompatible:int32;destinationCleared:boolean;ticketsUnaffected:boolean;}
@error model OutingContextError {@statusCode statusCode:400|401|403|404|409|422|500;error:string;existingPlanId?:string;impact?:OutingContextImpact;}
@route("/outings") interface FriendGroups {
 @get @route("/friends-summary") friendsSummary(@query offset?:int32):FriendsOutingPage;
 @get @route("/groups") groups(@query beforeActivity?:utcDateTime,@query beforeGroup?:string,@query matchMembers?:string):FriendGroup[];
 @post @route("/groups") create(@body body:CreateFriendGroup):FriendGroup;
 @get @route("/groups/{groupID}") group(@path groupID:string):FriendGroup;
 @post @route("/groups/{groupID}/actions") action(@path groupID:string,@body body:FriendGroupAction):OutingMutationResult;
 @get @route("/groups/{groupID}/messages") messages(@path groupID:string,@query before?:int64,@query collection?:"events",@query references?:string,@query includeShares?:boolean):GroupMessages;
 @post @route("/groups/{groupID}/messages") send(@path groupID:string,@body body:SendGroupMessage):OutingMutationResult;
 @post @route("/groups/{groupID}/outings") outing(@path groupID:string,@body body:CreateGroupOuting):OutingPlan;
 @get @route("/groups/{groupID}/outings") history(@path groupID:string,@query before?:string):GroupOutingsPage;
 @post @route("/plans/{planID}/attendance") attendance(@path planID:string,@body body:OutingAttendance):OutingMutationResult;
 @post @route("/plans/{planID}/context") updateContext(@path planID:string,@body body:UpdateOutingContext):OutingPlan|OutingContextError;
}
