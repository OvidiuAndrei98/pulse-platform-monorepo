import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { canOfferTransfer, eventPlanningContext, matchesPlanningContext, parsePlanSourceEvent, planningSessions, sessionEntryClosed } from '../src/outings/model';
import { catalogEntries, catalogRows, editableProgram, programDate, programEditor, programPreview, publicProgram, validateProgram } from '../src/events/program';
import { validPickedEvent } from '../src/outings/model';
import { translate } from '../src/i18n/translate';
import { venueTime } from '../src/events/dateTimeValues';

const now = new Date('2026-12-17T00:00:00Z');
const id = (n: number) => '7d140740-ce05-4945-97e8-' + String(n).padStart(12, '0');
const first = { id: id(1), date: '2026-12-20', startTime: '2026-12-20T18:00:00Z', endTime: '2026-12-21T04:00:00Z' };
const second = { id: id(2), date: '2026-12-21', startTime: first.endTime, lastEntryAt: '2026-12-21T21:00:00Z', endTime: '2026-12-22T03:00:00Z' };
const festival = {
  id: id(3), title: 'Fixture', city: 'Bucuresti', locationName: 'Venue', status: 'published',
  startTime: first.startTime, endTime: second.endTime, program: { mode: 'continuous' as const, sessions: [first, second] },
};

test('only the server-confirmed deadline lets a second-night ticket transfer after opening', () => {
  const ticket = { ...festival, isValidated:false, sessionIds:[second.id] };
  const cutoff = Date.parse(second.startTime);
  assert.equal(canOfferTransfer(ticket,now.getTime()),false);
  assert.equal(canOfferTransfer({...ticket,transferDeadline:second.startTime},cutoff-1),true);
  assert.equal(canOfferTransfer({...ticket,transferDeadline:second.startTime},cutoff),false);
  assert.equal(canOfferTransfer({...ticket,transferDeadline:first.startTime},cutoff-1),false);
  assert.equal(canOfferTransfer({...ticket,transferDeadline:second.startTime,admissionBlocked:true},cutoff-1),false);
});

test('one result per edition, explicit entry choice, and no reuse after a change of night',()=>{
  const copy=(key:string,values?:Record<string,string|number>)=>translate('ro',key,values);
  const city=festival.city, date=second.date;
  const tier={id:id(6),name:"Bilet 2",capacity:4,ticketsSold:4,priceRon:14,startSales:now.toISOString(),endSales:second.endTime,sessionIds:[second.id]};
  const event={...festival,ticketTypes:[tier]};
  const entries=catalogEntries([event],{city,date},true,'ro',copy,now);
  const {choices,readOnly}=entries[0];
  assert.equal(readOnly,false);
  assert.equal(choices.length,1);
  assert.equal(choices[0].pick.sessionId,second.id);
  assert.match(choices[0].note,/Continuă până pe 22.*05:00/);
  assert.match(choices[0].note,/Epuizat/);
  assert.equal(validPickedEvent(choices[0].pick,date,city,now),true);
  assert.equal(validPickedEvent(choices[0].pick,first.date,city,now),false);
  assert.equal(validPickedEvent(choices[0].pick,date,"Cluj-Napoca",now),false);
  const afterEntry=new Date('2026-12-22T00:00:00Z');
  const late=catalogEntries([event],{city,date},true,'ro',copy,afterEntry)[0];
  assert.equal(late.readOnly,true);
  assert.match(late.choices[0].note,/Acum · până la 05:00.*Acces închis/);
  assert.equal(validPickedEvent(choices[0].pick,date,city,afterEntry),false);
  const sessions=publicProgram(event,'ro',copy,now);
  assert.deepEqual(sessions.map(s=>s.tickets),['',tier.name]);
  assert.equal(catalogEntries([event],undefined,true,'ro',copy,now)[0].choices.length,2);
  assert.equal(catalogEntries([event],undefined,false,'ro',copy,now)[0].choices.length,0);
  const legacy={...event,program:undefined};
  assert.equal(catalogEntries([legacy],{city,date},true,'ro',copy,now).length,0);
  assert.equal(catalogEntries([{...legacy,checkProgram:true}],{city,date},true,'ro',copy,now)[0].readOnly,true);
  const mixed=catalogEntries([{...legacy,id:id(8),checkProgram:true},event],{city,date},true,'ro',copy,now);
  assert.deepEqual(catalogRows(mixed,false),[mixed[1],{advisoryCount:1}]);
  assert.deepEqual(catalogRows(mixed,true),[mixed[1],{advisoryCount:1},mixed[0]]);
  assert.equal(mixed[1].choices[0].pick.sessionStartTime,second.startTime);
  const secondShow={...second,id:id(7),startTime:'2026-12-21T20:00:00Z'};
  const overlapping={...event,program:{mode:'daily' as const,sessions:[first,second,secondShow]}};
  const sameNight=catalogEntries([overlapping],{city,date},true,'ro',copy,now);
  assert.equal(sameNight.length,1);
  assert.deepEqual(sameNight[0].choices.map(row=>row.pick.sessionId),[second.id,secondShow.id]);
});

test('a confirmed second night survives source parsing, including late entry rules', () => {
  const parsed = parsePlanSourceEvent(festival);
  const context = { outingDate: second.date, city: festival.city, sessionId: second.id };
  assert.ok(matchesPlanningContext(parsed, context));
  assert.deepEqual(eventPlanningContext(parsed, now, second.date), context);
  assert.equal(eventPlanningContext(parsed, now), undefined, 'never silently pick a night');
  assert.equal(eventPlanningContext(parsed, now, second.date, first.id), undefined);
  assert.deepEqual(planningSessions(parsed, second.date, now), [second]);
  assert.deepEqual(planningSessions(parsed, second.date, new Date(second.endTime)), []);
  const afterDoorsClose = new Date('2026-12-21T22:45:00Z');
  assert.equal(sessionEntryClosed(second, afterDoorsClose), true);
  assert.deepEqual(planningSessions(parsed, second.date, afterDoorsClose), [second]);
  assert.equal(eventPlanningContext(parsed, afterDoorsClose, second.date), undefined);
  assert.deepEqual(planningSessions(parsed, '2026-12-22', now), []);
  assert.deepEqual(planningSessions({ ...parsed, program: undefined }, second.date, now), []);
});

test('Studio confirms access dates separately from closing and never duplicates inventory', () => {
  let serial = 10;
  const nextId = () => id(serial++);
  for (const endTime of ['2026-12-22T05:00', '2026-12-22T06:00', '2026-12-22T06:05']) {
    const edition = { startTime: '2026-12-20T20:00', endTime };
    const editor = programEditor(edition,nextId);
    assert.ok(editor.needsReview);
    const program = editor.choose('continuous')!;
    assert.deepEqual(program.sessions.map(s => s.date), [first.date,second.date]);
    assert.equal(program.sessions[1].endTime,endTime);
    assert.match(programPreview(program,'en'),/20 Dec, 21 Dec/);
    const venue = {startTime:venueTime(edition.startTime),endTime:venueTime(edition.endTime),program};
    assert.deepEqual(validateProgram({...venue,ticketTypes:[{}]}).errors,{'ticketTypes.0.sessionIds':'studioFlow.editor.selectSession'});
    const pass = {sessionIds:program.sessions.map(s=>s.id),ticketsSold:1};
    const checked = validateProgram({...venue,ticketTypes:[pass]});
    assert.deepEqual(checked.errors,{});
    const saved = editableProgram(checked.program);
    assert.equal(saved?.sessions[1].startTime,'2026-12-21T06:00');
    const locked = programEditor({...edition,program,ticketTypes:[pass]},nextId);
    assert.equal(locked.choose('single'),program);
    assert.equal(locked.canRemove(program.sessions[0]),false);
  }
});

test('Studio resolves calendar-local openings before checking real durations across DST', () => {
  for (const [month,night,next,hours] of [['03','28','29',23],['10','24','25',25]] as const) {
    const date = '2026-'+month+'-';
    const edition = {startTime:date+night+'T06:00',endTime:date+next+'T06:00'};
    const program = programEditor(edition,()=>id(10)).choose('daily')!;
    const venue = {startTime:venueTime(edition.startTime),endTime:venueTime(edition.endTime),program};
    const result = validateProgram(venue);
    const row = result.program!.sessions[0];
    assert.deepEqual(result.errors,{});
    assert.equal(Date.parse(row.endTime)-Date.parse(row.startTime),hours*3600000);
    program.sessions[0].lastEntryAt=date+next+'T03:30';
    assert.equal(validateProgram(venue).errors.program,'studioFlow.editor.dst');
  }
  assert.equal(programDate('2026-12-21T05:59'),first.date);
  assert.equal(programDate('2026-12-21T06:00'),second.date);
  assert.equal(programDate('2026-12-30T01:22'),'2026-12-29');
});

test('daily programs distinguish a closing-only morning from the next actual opening',()=>{
  let serial=20;
  const seed=(startTime:string,endTime:string)=>programEditor({startTime,endTime},()=>id(serial++)).choose('daily')!.sessions;
  const morning=seed('2026-12-20T01:22','2026-12-22T00:40');
  assert.deepEqual(morning.map(s=>s.date),['2026-12-19','2026-12-20']);
  assert.equal(morning[0].endTime,'2026-12-21T00:40');
  assert.equal(seed('2026-12-20T20:00','2026-12-22T06:05').length,2);
  const early=seed('2026-12-20T20:00','2026-12-22T22:00');
  assert.equal(early.length,3);
  assert.equal(early[1].endTime,'2026-12-21T22:00');
});

test('explicit morning sessions, overlaps and cancellations keep their declared identity', () => {
  const morning = { ...second, startTime: '2026-12-21T03:30:00Z' };
  const event = { ...festival, program: { mode: 'daily' as const, sessions: [morning, { ...second, id: id(4) }, { ...first, cancelled: true }] } };
  assert.deepEqual(planningSessions(event, first.date, now), []);
  assert.equal(planningSessions(event, second.date, now).length, 2);
  assert.equal(eventPlanningContext(event, now, second.date), undefined);
  assert.equal(eventPlanningContext(event, now, second.date, second.id)?.sessionId, second.id);
  assert.throws(() => parsePlanSourceEvent({ ...event, program: { ...event.program, sessions: [morning, morning] } }));
});
