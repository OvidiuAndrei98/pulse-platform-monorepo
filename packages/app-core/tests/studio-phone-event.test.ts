import assert from "node:assert/strict";
import test from "node:test";
import { workspaceOptions } from "../src/studio/workspace";
import { gateTime } from "../src/studio/gateAccess";
import { linkGroup, phoneLinks } from "../src/studio/phoneEvent";
import { studioEdition } from "../src/studio/flow";
import { summaryModel } from "../src/studio/summary";
import { entryFrame } from "../src/studio/entryChart";
import { liveSummary } from "../src/studio/liveSummary";
import { cancellationInput, entryRow, gateLabel, phonePage, phoneTabs, runningOrder, teamStatus } from "../src/studio/phoneEvent";
import type { StudioOperations } from "../src/studio/operations";

const event = {
  id:"test", title:"Test", status:"published", startTime:"2026-12-19T20:45:00Z", endTime:"2026-12-20T05:00:00Z",
  ticketTypes:[{capacity:50}],
};
const asOf="2026-12-20T01:14:30Z";
const now=Date.parse(asOf);
const internal=studioEdition(event, now);

test("S03 S07 S48–51 S75–76 · phone tabs respect state and legacy routes cannot open a restricted tool",()=>{
  assert.deepEqual(phoneTabs(internal,false).map(x=>x.label),["Overview","Sales","Entries"]);
  const draft=studioEdition({...event,status:"draft"},now);
  const external=studioEdition({...event,externalTicketUrl:"https://example.test"},now);
  assert.deepEqual(phoneTabs(draft,true),[{value:"summary",label:"Rezumat"}]);
  assert.equal(phonePage(draft,"mTickets"),"guests");
  assert.equal(phonePage(draft,"tickets"),"summary");
  for (const section of ["tickets","entries","guests","new-invite","types","codes"])
    assert.equal(phonePage(external,section),"summary");
  assert.equal(phonePage(internal,"overview","invitations"),"guests");
  assert.equal(phonePage(internal,"overview","codes"),"codes");
  assert.equal(phonePage(internal,"lineup"),"lineup");
  assert.equal(studioEdition(event,Date.parse(event.startTime)).canScan,true);
  assert.equal(studioEdition(event,Date.parse(event.endTime)).canScan,false);
});

test("S09 S10 S78–82 · calendar bins retain labels and totals, including silent and unavailable series",()=>{
  const data:StudioOperations={
    eventId:event.id,asOf,totalTicketsSold:25,totalRevenueBani:125000,
    scans:{totalTickets:27,totalScanned:24,minutes:Array(15).fill(0),hour:Array(12).fill(0),staff:1,duplicates:1,refusals:2,invitations:{used:0,issued:2}},
    cloakroom:{capacity:350,occupied:28,reserved:0,storedItems:28,staff:1,zones:2},
    social:{shares:4,groups:3,confirmations:1,attributedTickets:0,attributedRevenueBani:0},
  };
  const model=summaryModel(event,now,"en",data);
  const recent=[2,0,1,3,1,0,4,0,2,1,0,1,0,1,1];
  const minutes=[...Array(35).fill(0),2,0,0,0,0,5,0,0,0,0,...recent];
  const quarter=entryFrame({asOf,hour:false,minutes});
  assert.equal(quarter.count,17);
  assert.deepEqual(quarter.times,["03:00","03:05","03:10","03:14"]);
  assert.deepEqual(entryFrame({asOf,minutes,hour:true}).values,[0,0,0,0,0,0,0,2,5,7,7,3]);
  const later=entryFrame({asOf:"2026-12-20T01:29:30Z",minutes:[...minutes.slice(15),...Array(15).fill(0)],hour:false});
  assert.equal(later.count,0);
  assert.equal(liveSummary(model,data,later).admission,"89% checked in");
  assert.equal(liveSummary(model,data,later).percent,"50%");
  assert.equal(liveSummary(model,data,later).waiting,undefined);
  for(const hour of [true,false]){
    const empty=entryFrame({asOf,minutes:Array(60).fill(0),hour});
    assert.equal(empty.values.length,hour?12:15);
    assert.ok(empty.values.every(value=>value===0));
    assert.equal(empty.times.length,4);
    assert.equal(entryFrame({asOf,minutes:[0],hour}).available,false);
  }
  assert.equal(liveSummary(model,{...data,scans:{...data.scans,totalScanned:0}},later).admission,"0% checked in");
  assert.doesNotMatch(liveSummary(model,{...data,scans:{...data.scans,totalScanned:0,totalTickets:0}},later).admission,/%/);
});

test("S22 S25 · do not render an email as a name and keep event time across midnight",()=>{
  const row=entryRow({ticketId:"uniqueticket",holder:"private@example.test",ticketType:"VIP",validatedAt:asOf},false);
  assert.equal(row.name,"VIP");
  assert.equal(row.time,"03:14");
  assert.equal(row.initials,"");
});

test("S45 S84–85 · identical gate names, duplicate assignments and unknown presence",()=>{
  const gates=["1111cccc","2222cccc","3333bbbb"].map((id,i)=>({
    id,label:"Nord",startsAt:event.startTime,endsAt:event.endTime,revokedAt:i===2?asOf:null,
  }));
  assert.notEqual(gateLabel(gates[0]!,gates),gateLabel(gates[1]!,gates));
  const members=[true,true,false,false].map((online,i)=>({name:"Same",role:"entry" as const,id:String(i),online}));
  const status=teamStatus([...members,{...members[0]!,role:"desk"}],gates,now);
  assert.equal(status.members,"2 / 4 online");
  assert.equal(status.links,"2 / 3 active");
  assert.equal(teamStatus([{name:"Someone",id:"a",role:"entry"}],undefined,now).members,"1");
});

test("S71 · count Unicode code points after trimming, never permit credentials",()=>{
  for(const count of [9,10,4000,4001]){
    const r=cancellationInput("  "+"🎫".repeat(count)+"   ","");
    assert.equal(r.count,count);
    assert.equal(r.valid,count>=10 && count<=4000);
  }
  for(const url of ["https://user@example.com","https://u:p@example.com","http://example.test","https://","https://a.test/"+"a".repeat(2048)])
    assert.equal(cancellationInput("valid reason",url).valid,false);
  assert.equal(cancellationInput("valid reason"," https://example.test/file ").valid,true);
});

test("S86–87 · an overnight lineup follows the event clock without changing the source",()=>{
  const lineup=["01:00","03:00","23:30"].map(performanceTime=>({performanceTime}));
  assert.deepEqual(runningOrder(lineup,event.startTime).map(a=>a.performanceTime),["23:30","01:00","03:00"]);
  assert.equal(lineup[0]?.performanceTime,"01:00");
});

test("event picker includes the local hour, status and a distinct ID only on phone",()=>{
  const choices=["abc1234","def1234"].map(id=>({...event,id}));
  const desktop=workspaceOptions(choices,"en");
  const phone=workspaceOptions(choices,"en",now);
  assert.equal(desktop[0]?.subtitle,desktop[1]?.subtitle);
  assert.doesNotMatch(desktop[0]!.subtitle,/Live|22:45/);
  assert.match(phone[0]!.subtitle,/Live.*22:45/);
  assert.notEqual(phone[0]!.subtitle,phone[1]!.subtitle);
  assert.match(workspaceOptions(choices,"ro",Date.parse(event.startTime)-1)[0]!.subtitle,/Urmează/);
});

test("S21 S78–82 · late cache reads after a tab change cannot roll back a projected minute",()=>{
  for(const hour of [false,true]){
    const minutes=Array(60).fill(0);
    minutes[59]=3;
    minutes[hour?0:45]=7;
    const snap={asOf:"2026-12-20T01:14:59.600Z",minutes,hour};
    const initial=entryFrame(snap);
    const boundary=Date.parse("2026-12-20T01:15:00Z");
    const advanced=entryFrame(snap,initial,boundary);
    assert.equal(advanced.count,3);
    assert.equal(advanced.times.at(-1),"03:15");
    assert.equal(entryFrame(snap,advanced),advanced);
    assert.equal(entryFrame({...snap,asOf:"2026-12-20T01:14:35Z"},advanced),advanced);
    assert.equal(advanced.values.at(-1),0);
  }
});

test("S21 S45 · invitation labels require the API kind and preserve the ticket type",()=>{
  const row={ticketId:"ticket-1234",ticketType:"General",holder:"Alex"};
  assert.doesNotMatch(entryRow(row,false).detail,/Invitation/);
  assert.match(entryRow({...row,kind:"invitation"},false).detail,/Invitation · General · 1234/);
  assert.match(entryRow({...row,kind:"invitation"},true).detail,/Invitație/);
});

test("S45 S84 · group active, scheduled and past links before paging, with event-local times",()=>{
  const live={id:"A",label:"Nord",startsAt:event.startTime,endsAt:event.endTime};
  const rows=[{...live,id:"B",revokedAt:asOf},{...live,id:"C",startsAt:"2026-12-20T03:45:00Z"},live];
  assert.deepEqual(phoneLinks(rows,now).map(row=>linkGroup(row,now)),["activeLinks","scheduledLinks","previousLinks"]);
  assert.equal(rows[0]?.id,"B");
  assert.match(gateTime("en",live.startsAt,live.endsAt,true),/22:45.*20 Dec.*07:00/);
});
