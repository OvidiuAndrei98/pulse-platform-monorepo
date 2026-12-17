// Synthetic payloads used by App Core and both browsers. No user or payment data.
function chatCase(number, now = Date.now()) {
  const id = n => '00000000-0000-4000-8000-' + String(n).padStart(12, '0');
  const at = (days, hours = 20) => new Date(Math.floor(now / 86400000) * 86400000 + (days * 24 + hours) * 3600000).toISOString();
  const day = offset => at(offset,12).slice(0,10);
  const event = {id:id(10), title:'Night QA', location:'Venue QA', city:'București', imageUrl:'/party-event.webp', startTime:at(3), endTime:at(4,2), status:'published'};
  const actor = id(1), other = id(2);
  const roster = [actor,other].map((userId,i)=>({userId,username:i?'Other QA':'Viewer QA',status:'accepted'}));
  const members = roster.map(m=>({...m,attendance:'unanswered',ticketState:'none',hasTicket:false}));
  const me = members[0];
  const option = {eventId:event.id, eventStatus:'published', startTime:event.startTime, endTime:event.endTime, imageUrl:event.imageUrl, location:event.location, title:event.title, available:true, ticketAvailability:'on_sale', proposedBy:actor, reactions:[], referenceMessageId:id(101)};
  const plan = {id:id(30),groupId:id(20),ownerId:actor,title:'Friends QA',status:'accepted',outingDate:day(3),city:event.city,expiresAt:at(4,4),revision:2,decisionRound:2,lifecycle:'event_selected',chosenEventId:event.id,members,options:[option],confirmedCount:0,readyCount:0,allConfirmedReady:false};
  const group = {id:plan.groupId,name:'Chat QA',ownerId:actor,status:'accepted',revision:2,lastSeq:1,visibleAfterSeq:0,joinedAt:at(-2),unread:0,muted:false,preview:'',members:roster,outings:[plan],outingsHasMore:false};
  const message = {id:id(101),requestId:id(201),senderId:other,seq:1,kind:'event',content:'',createdAt:at(-1),username:'Other QA',eventId:event.id,event,outingId:plan.id,referenceMessageId:id(101)};
  const context = {decisionRound:2,title:plan.title,city:event.city,outingDate:day(3),candidateDates:[],chosenEventId:event.id,source:'organizer',changeId:id(501),eventTitle:event.title,location:event.location,startTime:event.startTime};
  const valid = () => Object.assign(me,{ticketState:'valid',hasTicket:true});
  const cancelled = () => {option.eventStatus=event.status='cancelled';plan.lifecycle='cancelled';option.available=false};
  const idea = () => {delete message.outingId;delete message.referenceMessageId;group.outings=[]};
  const comparing = () => {delete plan.chosenEventId;plan.lifecycle='choosing_event'};
  const changedTime = reconfirm => {plan.destinationChange={...context,change:'time',previousStartTime:at(3,19),reconfirm}};
  const messages = [message];
  switch(number) {
    case 1: changedTime(true);valid();break;
    case 2:
      comparing();plan.options=[];
      Object.assign(message,{kind:'outing',outingContext:{...context,chosenEventId:undefined,source:'member',change:'context',previousDate:day(2)}});
      delete message.event;delete message.referenceMessageId;delete message.eventId;break;
    case 3: cancelled();plan.myOrderId=id(50);break;
    case 4: plan.destinationChange={...context,change:'location',location:'New venue QA',previousLocation:event.location,reconfirm:true};me.attendance='yes';break;
    case 5: plan.destinationInvalid=true;plan.destinationChange={...context,change:'moved',eventDate:day(4),startTime:at(4)};break;
    case 6: plan.lifecycle='cancelled';valid();break;
    case 7: idea();break;
    case 8: idea();event.endTime=at(5,3);event.program={mode:'continuous',sessions:[3,4].map(d=>({id:id(300+d),date:day(d),startTime:at(d),endTime:at(d+1,3)}))};break;
    case 9: idea();comparing();option.eventId=id(11);group.outings=[plan];break;
    case 10: comparing();plan.ownerId=other;break;
    case 11: idea();option.eventId=plan.chosenEventId=id(11);group.outings=[plan];break;
    case 12: comparing();message.outingContext={...context,decisionRound:1};me.hasPreviousTicket=true;plan.previousEvents=[{eventId:event.id,title:event.title,changedAt:at(-1),hasTicket:true}];break;
    case 13: break;
    case 14: valid();break;
    case 15: me.attendance='yes';break;
    case 16: me.attendance='no';valid();break;
    case 17: changedTime(false);break;
    case 18: plan.meetingPoint='North';me.attendance='yes';break;
    case 19: valid();option.ticketAvailability='sold_out';break;
    case 20: option.ticketAvailability='sold_out';break;
    case 21: option.ticketAvailability='upcoming';option.salesStartAt=at(2);break;
    case 22: option.ticketAvailability='sales_ended';break;
    case 23: option.ticketAvailability='external';break;
    case 24: option.ticketAvailability='unavailable';me.ticketState='unknown';delete me.hasTicket;break;
    case 25: me.ticketState='offered';option.ticketAvailability='sold_out';break;
    case 26: plan.myCheckoutReservation={orderId:id(50)};break;
    case 27: plan.myPendingPayment={orderId:id(50)};break;
    case 28: plan.myOrderId=id(50);break;
    case 29: me.myAccessStatus='other_session';break;
    case 30: break; // Server confirmed failure, cleared reservation and returned new availability.
    case 31: option.startTime=event.startTime=new Date(now-60000).toISOString();plan.outingDate=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Bucharest'}).format(new Date(now-60000-21600000));break;
    case 32: me.ticketState='used';me.hasEntered=true;break;
    case 33: option.lastEntryAt=at(-1);break;
    case 34: plan.lifecycle='completed';plan.expiresAt=at(-1);break;
    case 35: cancelled();valid();break;
    case 36: cancelled();break;
    case 37: break; // Offline after initial read.
    case 38: case 39: idea();break;
    case 40: me.hasPreviousTicket=true;plan.previousEvents=[{eventId:event.id,title:event.title,changedAt:at(-1),hasTicket:true}];message.outingContext={...context,decisionRound:1};plan.chosenEventId=id(11);plan.options.push({...option,eventId:id(11),referenceMessageId:id(150),title:'New QA'});break;
    case 41: idea();delete message.event;break;
    case 42: event.status=option.eventStatus='postponed';break;
    default: throw Error('Unknown case');
  }
  if(me.attendance==='yes')plan.confirmedCount=1;
  return {actor,event:message.event,message,messages,group,now,offline:number===37};
}

// [public control, private destination, important additional content]
const expected = [
  ['answer','wallet','Still coming?'],['notice',null,'moved'],['none','order','Cancelled'],['answer','tickets','New venue QA'],['none','event','Rescheduled'],['none','wallet','Outing cancelled'],
  ['idea',null,'Propose outing'],['idea',null],['idea',null],['vote',null],['idea',null],['none','wallet','Previous plan'],
  ['answer','tickets'],['answer','wallet'],['answer','tickets'],['answer','wallet'],['answer','tickets'],['answer','tickets'],
  ['answer','wallet'],['answer','event','Sold out'],['answer','event','From '],['answer','event','Sales ended'],['answer','event','Ticket site'],['answer','plan','Check details'],
  ['answer','plan','View offer'],['answer','plan','Continue'],['answer','plan','View payment'],['answer','order','View order'],['answer','tickets','another night'],['answer','tickets'],
  ['answer','tickets'],['answer','wallet'],['none',null,'Entry closed'],['none',null],['none','wallet','Ticket status'],['none','event','Cancelled'],
  ['none',null,'Offline'],['idea',null],['idea',null],['none','wallet','Previous plan'],['none',null,'Event unavailable'],['none','event','Postponed']
];
module.exports = {chatCase,expected};

