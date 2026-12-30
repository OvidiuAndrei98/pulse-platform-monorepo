import "@typespec/http";
using TypeSpec.Http;
namespace Pulse;

union LocationSelection {
  venue: {kind: "venue"; venueId:string; expectedLocationRevision:int32;},
  manual: {kind: "manual"; name:string; address:string; city:string; latitude:float64; longitude:float64;},
  google: {kind: "google"; googlePlaceId:string;}
}
model VenuePoint { x:float64; y:float64; }
model VenueRenderSpec {
  segment?:string; geometryRevision?:int32; door?:VenuePoint; normal?:VenuePoint;
  schemaVersion:int32;
  footprint:VenuePoint[];
  placement:"whole"|"ground"|"upper"|"top"|"roof"|"outdoor";
  levels:int32; level:int32; height:float64;
  side:int32; fraction:float64; width:float64;
  style:string; facade:string; roof:string; light:string;
  material:string; windows:boolean; lights:boolean; intensity:float64;
  sign:string; signSize:float64; signSide:int32;
  decor:string[]; confirmed:boolean;
}
model VenueProfile {
  name:string; category:string; city:string; address:string; latitude:float64; longitude:float64;
  floor:string; description:string; directions:string; coverEventId?:string;
}
model SpottrVenueSummary extends VenueProfile {
  id:string; slug:string; status:string; locationRevision:int32; revision:int32;
  photo?:string; designVersion?:int32;
}
model VenueEdition {
  id:string; title:string; organizer:string; startTime:utcDateTime; endTime:utcDateTime;
  program?:EventProgram; bannerUrl?:string; isLive:boolean;
}
model SpottrVenuePublic extends SpottrVenueSummary {
  events:VenueEdition[]; design?:VenueRenderSpec;
}
model VenueAssociationPrivate {
  id:string; eventId:string; venueId:string; revision:int32; status:string; origin:string;
  reason?:string; event?:VenueEdition;
}
model MyVenueMembership { venue:SpottrVenueSummary; role:string; }
model VenueClaimSelf {
  id:string; venueId?:string; proposal:VenueProfile; kind:string; status:string;
  revision:int32; reason:string; createdAt:utcDateTime;
}
model VenueReviewDetail extends VenueClaimSelf {
  venueStatus?:string; venueRevision?:int32;
  applicant:string; contact:string; relation:string; channel:string; internalReason:string;
  history:{action:string; at:utcDateTime; reason:string;}[];
}
model VenueContact {
  id:string; name:string; role:string; revision:int32; kind:string; venueId:string;
  expires?:utcDateTime; venueName?:string;
}
model VenueAccount {
  // Summary reads omit the full history and pending items.
  hasApplications?:boolean; hasInvitations?:boolean;
  selection?:boolean; management?:boolean;
  disputedEditions?:VenueAssociationPrivate[];
  memberships:MyVenueMembership[]; claims:VenueClaimSelf[]; invitations:VenueContact[];
  partnerships:VenueContact[]; organizer:string; userId:string;
}
model VenueWorkspace {
  venue:SpottrVenueSummary; role:string; team:VenueContact[]; partners:VenueContact[];
  requests:VenueAssociationPrivate[]; pending:int32; draft?:VenueRenderSpec;
  designRevision:int32; versions:int32[];
}
model VenueAction {
  action:"claim"|"withdraw"|"resubmit"|"access"|"invite"|"revoke"|"accept"|"reject"|"transfer"|"role"|"remove"|"unlink"|"profile"|"draft"|"publish"|"restore"|"accept_once"|"accept_partner"|"decline"|"dispute"|"appeal"|"organize";
  idempotencyKey:string; venueId?:string; id?:string; revision?:int32;
  profile?:VenueProfile; contact?:string; relation?:string; channel?:string;
  role?:"manager"|"designer"; username?:string; reason?:string;
  cui?:string; companyName?:string;
  design?:VenueRenderSpec; version?:int32;
}
model VenueReview {
  action:"approve"|"attach"|"needs_info"|"reject"|"suspend"|"restore"|"archive"|"editorial";
  idempotencyKey:string; id?:string; venueId?:string; revision?:int32;
  reason:string; internalReason?:string; profile?:VenueProfile;
}
model VenueResult { id:string; revision:int32; status:string; }
@route("/venues") interface VenueDirectory {
  @get list(@query q?:string,@query city?:string,@query cursor?:string,@query west?:float64,@query east?:float64,@query north?:float64,@query south?:float64,@query zoom?:float64): {items:SpottrVenueSummary[]; nextCursor?:string; management:boolean; selection:boolean; render:boolean;};
  @get @route("/{id}") get(@path id:string):SpottrVenuePublic;
}
@route("/users/me/venues") interface VenueManagement {
  @get mine(@query summary?:boolean):VenueAccount;
  @get @route("/{id}") workspace(@path id:string,@query cursor?:string):VenueWorkspace;
  @post change(@body request:VenueAction):VenueResult;
}
@route("/admin/venues") interface VenueAdministration {
  @get queue(@query city?:string,@query status?:string,@query cursor?:string):{items:VenueReviewDetail[]; nextCursor?:string;};
  @post review(@body request:VenueReview):VenueResult;
}
