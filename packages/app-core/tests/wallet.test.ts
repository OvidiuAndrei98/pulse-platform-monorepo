import {strict as assert} from 'node:assert';
import {test} from 'node:test';
import {chooseWalletTicket,offsetToRevealTicket,reconcileWalletTickets,rememberWalletTicket,walletDate,walletGroups,walletMonths,walletStatus,type WalletTicket} from '../src/tickets/wallet';

const start='2026-12-25T20:00:00Z',end='2026-12-26T04:00:00Z',now=Date.parse('2026-12-06T00:00:00Z');
const ticket=(id:string,eventId='a',change:Partial<WalletTicket>={}):WalletTicket=>({
  id,eventId,startTime:start,endTime:end,isValidated:false,validationHash:'fixture-'+id,ticketTypeName:'General',...change,
});
test('equal start times keep distinct events and an event with ten mixed admissions stays together',()=>{
  const rows=[ticket('b1','b'),...Array.from({length:10},(_,i)=>ticket('a'+i,'a',i<2?{isValidated:true}:{}))];
  const groups=walletGroups(rows,'active',now);
  assert.deepEqual(groups.map(group=>[group.eventId,group.tickets.length]),[['a',10],['b',1]]);
  assert.equal(groups[0]?.tickets.filter(row=>walletStatus(row,now)==='active').length,8);
  assert.deepEqual(walletGroups(rows,'history',now),[]);
});
test('reconciliation takes only current rows for the opened event and preserves reading order',()=>{
  const a=ticket('a'),b=ticket('b'),c=ticket('c'),other=ticket('x','other');
  const refresh=reconcileWalletTickets(['a','b','c'],[c,{...b,isValidated:true},other,ticket('d')],'a');
  assert.deepEqual(refresh.map(row=>row.id),['b','c','d']);
  assert.equal(refresh[0]?.isValidated,true);
  assert.ok(!refresh.some(row=>row.id===a.id));
});
test('a previous selection must belong to this account and remain a valid admission to win over another eligible QR',()=>{
  const rows=[ticket('1'),ticket('2'),ticket('3')],group={eventId:'a',tickets:rows};
  rememberWalletTicket('qa-a','a','3');
  assert.equal(chooseWalletTicket('qa-a',group,now)?.id,'3');
  assert.equal(chooseWalletTicket('qa-b',group,now)?.id,'1');
  assert.equal(chooseWalletTicket('qa-a',{...group,tickets:[rows[0]!,rows[1]!,{...rows[2]!,isValidated:true}]},now)?.id,'1');
  assert.equal(walletStatus(ticket('4','a',{validationHash:''}),now),'unavailable');
});
test('entering the picker adjusts only when the selected ticket is outside the visible interval',()=>{
  assert.equal(offsetToRevealTicket(200,340,220,63),200);
  assert.equal(offsetToRevealTicket(200,340,100,60),100);
  assert.equal(offsetToRevealTicket(200,340,500,63),223);
});
test('date and month labels follow event time, and invalid input cannot crash a wallet header',()=>{
  assert.equal(walletDate(start,'en').clock,'22:00');
  assert.equal(walletDate('unknown','en').heading,'');
  const rows=[ticket('1','a',{startTime:'2026-01-31T23:00:00Z',endTime:'2026-02-01T04:00:00Z'})];
  assert.equal(walletMonths(walletGroups(rows,'history',now),'ro')[0]?.key,'2026-02');
});
