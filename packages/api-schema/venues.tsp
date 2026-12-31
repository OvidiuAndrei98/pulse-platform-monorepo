import "@typespec/http";
using TypeSpec.Http;
namespace Pulse;

union LocationSelection {
  venue: {kind: "venue"; venueId:string; expectedLocationRevision:int32;},
  manual: {kind: "manual"; name:string; address:string; city:string; latitude:float64; longitude:float64;},
  google: {kind: "google"; googlePlaceId:string;}
}
model VenuePoint { x:float64; y:float64; }
// Open rings in local metres. GeoJSON adapters close each ring exactly once.
model VenuePolygon { outer:VenuePoint[]; holes:VenuePoint[][]; }
model VenueAnchor {
  longitude:float64; latitude:float64; locationRevision:int32; axes:"ENU"; units:"m";
}
model VenueHost {
  polygons:VenuePolygon[]; source:"manual"|"legacy"|"map"; revision:int32;
  levelHeights:float64[]; base:float64; confirmed:boolean;
  id?:string; reference?:string; estimated?:boolean; slopedRoof?:boolean;
}
model VenueZone {
  id:string; kind:"indoor"|"roof"|"outdoor"; level:int32;
  // Whole zones reference the host footprint, including its holes.
  whole:boolean; polygons:VenuePolygon[];
  spaces?:VenueSpace[];
}
// V3. The supporting zone includes the open remainder. Edge keys are
// direction independent. Door fractions start at the lesser ENU endpoint.
model VenueSpace {
  id:string; footprint:VenuePolygon; enclosure:"open"|"covered"|"closed";
  clearHeight:float64; roof:"solid"|"skylight";
  walls:{segment:string; finish:"glass"|"solid"|"sill"|"open";}[];
  door?:{segment:string; fraction:float64; width:float64; type:"single"|"double"|"sliding";};
}
model VenueObject {
  kind:string; zoneId:string; point:VenuePoint; rotation:float64; scale:float64;
  id?:string; locked?:boolean; groupId?:string;
  finish?:"wood"|"stone"|"brass"; bar?:"straight"|"island"|"oval"|"u";
  stools?:int32; lit?:boolean;
}
model VenueEntrance {
  point:VenuePoint; normal:VenuePoint; start:VenuePoint; end:VenuePoint;
  segment:string; polygon:int32; zoneId?:string;
  side:int32; fraction:float64; width:float64; longitude:float64; latitude:float64;
}
model VenueAppearance {
  frame?:string; signSegment?:string;
  faces?:{segment:string; windows?:boolean; lights?:boolean; facade?:string;}[];
  objects?:VenueObject[];
  windowCount?:int32; signBack?:boolean; signFont?:string; signLit?:boolean; signPanel?:boolean;
  logoEventId?:string; entryWidth?:float64; layout?:int32; lightSides?:int32[];
  instructions?:string; shared?:boolean;
}
model VenueRenderSpec {
  anchor?:VenueAnchor; host?:VenueHost; zones?:VenueZone[];
  entrance?:VenueEntrance; appearance?:VenueAppearance;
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
  venueName?:string; reviewRequested?:boolean; appealReason?:string; canAppeal?:boolean; canDecide?:boolean;
  reason?:string; event?:VenueEdition;
}
model MyVenueMembership { venue:SpottrVenueSummary; role:string; }
model VenueClaimInfo {
  id:string; venueId?:string; proposal:VenueProfile; kind:string; status:string;
  revision:int32; reason:string; createdAt:utcDateTime;
}
model VenueClaimSelf extends VenueClaimInfo {
  contact?:string; relation?:string; channel?:string;
}
model VenueReviewDetail extends VenueClaimInfo {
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
  selection?:boolean; management?:boolean; render?:boolean;
  hasPartnerships?:boolean; hasPendingActions?:boolean; hasDisputes?:boolean;
  disputedEditions?:VenueAssociationPrivate[];
  memberships:MyVenueMembership[]; claims:VenueClaimSelf[]; invitations:VenueContact[];
  partnerships:VenueContact[]; organizer:string; userId:string;
}
model VenueWorkspace {
  venue:SpottrVenueSummary; role:string; team:VenueContact[]; partners:VenueContact[];
  requests:VenueAssociationPrivate[]; pending:int32; draft?:VenueRenderSpec;
  program?:VenueAssociationPrivate[]; nextProgramCursor?:string; nextCursor?:string;
  designRevision:int32; versions:int32[];
}
model VenueAction {
  designSchemaVersion?:int32;
  action:"claim"|"withdraw"|"resubmit"|"access"|"invite"|"revoke"|"accept"|"reject"|"transfer"|"role"|"remove"|"unlink"|"profile"|"draft"|"publish"|"unpublish"|"restore"|"accept_once"|"accept_partner"|"decline"|"dispute"|"appeal"|"organize";
  idempotencyKey:string; venueId?:string; id?:string; revision?:int32;
  profile?:VenueProfile; contact?:string; relation?:string; channel?:string;
  role?:"manager"|"designer"; username?:string; reason?:string;
  cui?:string; companyName?:string;
  design?:VenueRenderSpec; version?:int32;
}
model VenueReview {
  action:"approve"|"attach"|"needs_info"|"reject"|"suspend"|"restore"|"archive"|"editorial"|"confirm_location"|"deny_location";
  idempotencyKey:string; id?:string; venueId?:string; revision?:int32;
  reason:string; internalReason?:string; profile?:VenueProfile;
}
model VenueCase {
  id:string; venueId:string; venueName:string; revision:int32; openedAt:utcDateTime;
  event:VenueEdition; tickets:int32; urgent:boolean; reason:string; appealReason?:string;
  canConfirm:boolean; history:{action:string; at:utcDateTime; reason:string;}[];
}
model VenueResult { id:string; revision:int32; status:string; }
@route("/venues") interface VenueDirectory {
  @get list(@query q?:string,@query city?:string,@query cursor?:string,@query west?:float64,@query east?:float64,@query north?:float64,@query south?:float64,@query zoom?:float64): {items:SpottrVenueSummary[]; nextCursor?:string; management:boolean; selection:boolean; render:boolean;};
  @get @route("/{id}") get(@path id:string):SpottrVenuePublic;
}
@route("/users/me/venues") interface VenueManagement {
  @get mine(@query summary?:boolean):VenueAccount;
  @get @route("/{id}") workspace(@path id:string,@query cursor?:string,@query programCursor?:string):VenueWorkspace;
  @post change(@body request:VenueAction):VenueResult;
}
@route("/admin/venues") interface VenueAdministration {
  @get @route("/cases") cases(@query cursor?:string):{items:VenueCase[]; nextCursor?:string;};
  @get queue(@query city?:string,@query status?:string,@query cursor?:string):{items:VenueReviewDetail[]; nextCursor?:string;};
  @post review(@body request:VenueReview):VenueResult;
}
