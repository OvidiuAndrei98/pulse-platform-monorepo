import "@typespec/http";
using TypeSpec.Http;
namespace Pulse;

model WardrobeItems { coat: int32; bag: int32; backpack: int32; }
model WardrobeEvent { id: string; title: string; canManage: boolean; startTime?:string; endTime?:string; status?:string; location?:string; bannerUrl?:string; configured?:boolean; occupiedCount?:int64; storedItems?:int64; }
model WardrobeZone {
 id: string; name: string; @pattern("^[A-Z]{1,8}$") prefix: string; kind: "any" | "coat" | "bag";
 capacity: int32; enabled: boolean; revision: int32; occupied: int32;
 @doc("One-based place numbers for all stored deposits in this zone when places is true.")
 storedNumbers?: int32[];
 @doc("One-based place numbers for all unexpired reservations in this zone when places is true.")
 reservedNumbers?: int32[];
 @doc("Total items remaining in stored deposits in this zone when places is true.")
 storedItems?: int32;
}
model WardrobeDeposit {
 id: string; eventId: string; eventTitle: string; userId: string | null; customerName: string;
 zoneId: string; zoneName: string; number: string; status: "reserved" | "stored" | "returned" | "cancelled";
 items: WardrobeItems; remaining: WardrobeItems; revision: int32; reservedUntil: utcDateTime;
 createdAt: utcDateTime; storedAt: utcDateTime | null; returnedAt: utcDateTime | null;
 pickupId: string | null; pickupItems: WardrobeItems | null; pickupExpiresAt: utcDateTime | null; pickupApproved: boolean | null;
}
model WardrobeMine { deposits: WardrobeDeposit[]; staffAccess: boolean; }
model WardrobeStaff { id: string; name: string; role: "operator" | "supervisor"; online?: boolean; }
model WardrobeAudit { id: string; action: string; actor: string; depositId: string | null; details: Record<unknown>; at: utcDateTime; }
model WardrobeOverview {
 eventId: string; title: string; canManage: boolean; canRecover: boolean; accepting: boolean;
 eventEnded: boolean; unclaimedCount: int64; unclaimedItems: int64; storedItems?: int64;
 zones: WardrobeZone[]; staff: WardrobeStaff[]; deposits: WardrobeDeposit[]; nextCursor: string; audit: WardrobeAudit[];
 @doc("Matching deposits before pagination when counts are requested.")
 matchedDeposits?: int32;
 @doc("Matching activity entries before pagination when audit and counts are requested.")
 matchedAudit?: int32;
 @doc("Pass as auditBefore to continue the activity list independently of deposit pagination.")
 nextAuditCursor?: string;
}
model WardrobeCommand {
 action: "zone" | "staff" | "remove-staff" | "lookup" | "reserve" | "store" | "cancel" | "move" | "request-pickup" | "cancel-pickup" | "return" | "recover";
 code?: string; zoneId?: string; depositId?: string; requestId?: string; revision?: int32;
 items?: WardrobeItems; additional?: boolean; pickupId?: string; reason?: string;
 name?: string; @pattern("^[A-Z]{1,8}$") prefix?: string; kind?: "any" | "coat" | "bag"; capacity?: int32; enabled?: boolean;
 email?: string; role?: "operator" | "supervisor"; userId?: string;
}
model WardrobeCommandResult { deposit?: WardrobeDeposit; deposits?: WardrobeDeposit[]; ok?: boolean; }
@error model WardrobeError { @statusCode statusCode: 400 | 401 | 403 | 404 | 409 | 500; @body response: { error: string; }; }
@route("/wardrobe") interface WardrobeOperations {
 @get @route("/mine") myWardrobe(): WardrobeMine | WardrobeError;
 @post @route("/mine/{depositId}/confirm") approveWardrobePickup(@path depositId: string, @body payload: { pickupId: string; approve: boolean; }): { ok: boolean; } | WardrobeError;
 @get @route("/events") wardrobeEvents(): WardrobeEvent[] | WardrobeError;
 @get @route("/events/{eventId}") wardrobeOverview(
   @path eventId: string, @query q?: string, @query history?: boolean, @query unclaimed?: boolean,
   @query before?: string, @query includeAudit?: boolean, @query counts?: boolean,
   @query zoneId?: string, @query status?: "reserved" | "stored" | "returned" | "cancelled",
   @query item?: "coat" | "bag" | "backpack", @query minutes?: 15 | 60,
   @query activity?: "drop" | "pickup", @query outcome?: "completed" | "cancelled",
   @query auditBefore?: string,
   @doc("Include the full place inventory for each zone independently of list filters and pagination.")
   @query places?: boolean
 ): WardrobeOverview | WardrobeError;
 @get @route("/events/{eventId}/deposits/{depositId}") wardrobeDeposit(@path eventId: string, @path depositId: string): { deposit: WardrobeDeposit; } | WardrobeError;
 @post @route("/events/{eventId}/commands") wardrobeCommand(@path eventId: string, @body payload: WardrobeCommand): WardrobeCommandResult | WardrobeError;
}
