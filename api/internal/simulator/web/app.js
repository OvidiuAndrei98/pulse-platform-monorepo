const $=id=>document.getElementById(id),form=$('config');let presets={},current=null,busy=false,credentialsRunId,credentialsPending,refreshVersion=0;
const text=(tag,value,className)=>{const n=document.createElement(tag);n.textContent=value;if(className)n.className=className;return n};
async function call(path,body){const response=await fetch('/control/'+path,{method:body===undefined?'GET':'POST',headers:{'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});if(!response.ok)throw Error((await response.text()).slice(0,300));return response.status===204?null:response.json()}
function scenarioHelp(){
 const interactive=form.elements.preset.value==='interactive',total=form.elements.preset.value==='total';
 form.elements.organizers.closest('label').hidden=!total;form.elements.durationSeconds.min=total?'0':'10';
 for(const name of ['concurrency','model','journeysPerMinute'])form.elements[name].closest('label').hidden=interactive||(total&&name!=='concurrency')||(name==='journeysPerMinute'&&form.elements.model.value!=='arrival-rate');
 form.elements.people.max=interactive?'8':'5000';form.elements.people.step=interactive?'4':'1';
 let guide=$('scenario-guide');if(!guide){guide=text('p','');guide.id='scenario-guide';form.elements.preset.closest('label').after(guide)}
 guide.textContent=interactive?'Alege 4 sau 8 participanți, cu tine inclus. Pregătește testul, intră în aplicație cu Participant, apoi apasă Pornește pentru prietenii virtuali.':total?'Total continuă până apeși Oprește și verifică (durată 0). Pregătește → intră cu Participant → Pornește. Boții acceptă invitații, răspund și propun ieșiri; organizatorii publică evenimente noi. Contul Participant rămâne al tău.':'Alege numărul de participanți și traficul pe care vrei să-l simulezi.';
}
function defaults(){const c=presets[form.elements.preset.value];if(!c)return;for(const[k,v]of Object.entries(c)){if(form.elements[k])form.elements[k].value=v}scenarioHelp()}
function configuration(){const c={};for(const[k,v]of new FormData(form)){c[k]=['preset','model','incident'].includes(k)?v:Number(v)}return c}
async function action(name,body={}){if(busy)return;busy=true;$('notice').textContent='';try{await call(name,body);await refresh()}catch(e){$('notice').textContent=e.message}finally{busy=false;recoveryHelp();renderTotal()}}
function recoveryHelp(){
 let panel=$('run-recovery');
 if(!panel){
  panel=document.createElement('section');panel.id='run-recovery';panel.hidden=true;
  const heading=text('h2',''),description=text('p',''),actions=document.createElement('div');heading.id='recovery-title';description.id='recovery-description';actions.className='actions';
  const report=text('a','Descarcă raportul');report.href='/control/report';
  const cleanup=text('button','Curăță datele testului');cleanup.id='recovery-cleanup';cleanup.className='primary';cleanup.onclick=()=>void action('cleanup');
  actions.append(report,cleanup);panel.append(heading,description,actions);$('connection').after(panel);
 }
 const state=current?.state;panel.hidden=!['ABORTED','INCOMPLETE','FAIL','PASS'].includes(state);
 if(panel.hidden)return;
 $('recovery-title').textContent=state==='ABORTED'?'Test întrerupt':state==='PASS'?'Test încheiat':state==='INCOMPLETE'?'Test incomplet':'Test încheiat cu probleme';
 $('recovery-description').textContent=(state==='ABORTED'?'Rularea s-a oprit, de exemplu la repornirea serverului. ':state==='PASS'?'Poți pregăti o altă rulare. ':'Verifică raportul înainte de următoarea rulare. ')+'Pentru un test nou, curăță datele acestei rulări. Se șterg conturile, grupurile și biletele fictive ale testului; rapoartele se păstrează.';
 $('recovery-cleanup').disabled=busy;
}
function progressHelp(){
 let panel=$('run-progress');
 if(!panel){
  panel=document.createElement('section');panel.id='run-progress';panel.hidden=true;
  const title=text('h2','');title.id='progress-title';
  const actions=document.createElement('div');actions.className='actions';actions.id='progress-actions';
  for(const id of ['qr-button','advance']){const anchor=document.createElement('span');anchor.hidden=true;anchor.id=id+'-home';$(id).before(anchor)}
  actions.append($('start'));panel.append(title,$('waiting'),actions);$('connection').after(panel);
 }
 const interactive=current?.config.preset==='interactive',running=current?.state==='RUNNING',prepared=current?.state==='PREPARED';
 panel.hidden=!running&&!prepared;
 $('start').hidden=!prepared;
 if(prepared){$('progress-title').textContent='Test pregătit';$('waiting').textContent=interactive?'Intră pe telefon cu Participant, apoi apasă Pornește pentru a activa prietenii virtuali.':'Apasă Pornește. Utilizatorii virtuali vor parcurge automat scenariul.'}
 else if(running){$('progress-title').textContent=current.paused?'Prietenii virtuali sunt în pauză':interactive?(current.waitingFor?'Este rândul tău':'Prietenii virtuali lucrează'):'Test automat în desfășurare';if(!current.waitingFor)$('waiting').textContent=interactive?'Se execută următoarele acțiuni din scenariu.':'La încheiere apare rezultatul și raportul rulării.'}
 if(running&&!current.paused&&current.phase==='authentication'){
  $('progress-title').textContent='Se autentifică participanții';
  $('waiting').textContent=(current.readyActors??0)+' / '+current.config.people+' conturi autentificate. Urmează pregătirea grupurilor și traficul automat.';
 }else if(running&&!current.paused&&current.phase==='setup'){
  $('progress-title').textContent='Se pregătesc grupurile și evenimentele';
  $('waiting').textContent='Conturile sunt autentificate. Se trimit invitațiile înainte să înceapă acțiunile automate.';
 }
 const camera=interactive&&running&&current.waitingFor?.startsWith('Proba camerei');
 const finish=interactive&&running&&current.waitingFor?.includes('Încheie evenimentul');
 for(const[id,show]of [['qr-button',camera],['advance',finish]]){
  if(show)$('progress-actions').append($(id));else $(id+'-home').after($(id));
 }
 $('qr-button').disabled=!current||current.state==='ABORTED';
}
async function showCameraQR(){
 try{
  await call('camera',{});const response=await fetch('/control/camera-qr');if(!response.ok)throw Error(await response.text());
  const image=$('qr');if(image.src.startsWith('blob:'))URL.revokeObjectURL(image.src);image.src=URL.createObjectURL(await response.blob());image.hidden=false;
  if(current?.waitingFor?.startsWith('Proba camerei'))$('run-progress').append(image);
  image.scrollIntoView({block:'nearest'});
 }catch(e){$('notice').textContent=e.message}
}
async function credentials(runId){
 const root=$('credentials');
 if(!runId){
  if(credentialsRunId!==null)root.replaceChildren(text('p','Apasă „Pregătește testul”. Aici vor apărea emailul și parola pentru aplicație.'));
  credentialsRunId=null;
  return;
 }
 if(credentialsRunId===runId)return;
 if(credentialsPending?.runId===runId)return credentialsPending.promise;
 const request={runId,promise:null};
 credentialsPending=request;
 root.replaceChildren(text('p','Se încarcă datele de login…'));
 request.promise=(async()=>{
  const c=await call('credentials');
  // A prepare/cleanup in another window may finish while this request is in flight.
  if(current?.runId!==runId||(c.runId&&c.runId!==runId))return;
  if(!c.password||c.available===false){
   root.replaceChildren(text('p','Parola temporară nu mai este disponibilă după repornirea simulatorului. Curăță rularea veche și pregătește un test nou.'));
   credentialsRunId=runId;
   return;
  }
  const rows=[];
  for(const[role,label,a]of [['participant','Participant — contul tău pe telefon',c.operator],...(c.organizers??(c.organizer?[c.organizer]:[])).map((a,i)=>['organizer-'+i,'Organizator '+(i+1),a]),['admin','Admin de test',c.admin],...c.validators.map((a,i)=>['gate-'+(i+1),a.name,a])]){
   const row=document.createElement('div');row.dataset.role=role;
   const email=text('code',a.email);email.dataset.field='email';
   const password=text('code',c.password);password.dataset.field='password';
   row.append(text('strong',label),text('span','Email','credential-label'),email,text('span','Parolă','credential-label'),password);
   rows.push(row);
  }
  root.replaceChildren(...rows);
  credentialsRunId=runId;
 })().catch(()=>{
  if(current?.runId!==runId)return;
  root.replaceChildren(text('p','Datele de login nu au putut fi încărcate. Panoul va încerca din nou automat.'));
 }).finally(()=>{if(credentialsPending===request)credentialsPending=undefined});
 return request.promise;
}
function metric(value,label){const n=text('div','','metric');n.append(text('strong',value),text('span',label));return n}
function groupedChecks(checks){
 const all={};
 for(const check of checks){
  const level=check.unverified?1:check.passed?0:2,row=all[check.name]??={...check,count:0,level};
  row.count++;if(level>row.level){row.level=level;row.detail=check.detail}
 }
 return Object.values(all).map(row=>text('li',(row.level===2?'✕ ':row.level===1?'? Neverificat: ':'✓ ')+row.detail+(row.count>1?' ×'+row.count:''),row.level===2?'fail':row.level===1?'unverified':'pass'));
}
async function refresh(){const version=++refreshVersion,state=await call('status');if(version!==refreshVersion)return;const previousRunId=current?.runId;current=state.report;if(current&&current.runId!==previousRunId){for(const[k,v]of Object.entries(current.config)){if(form.elements[k])form.elements[k].value=v}scenarioHelp()}for(const control of form.elements)control.disabled=!!current&&control.name!=='incident';$('environment').textContent='Mediu verificat: '+state.environment;$('api').textContent=state.apiURL;$('state').textContent=current?.state||state.state;const running=current?.state==='RUNNING';$('prepare').disabled=!!current;$('start').disabled=!current||current.state!=='PREPARED';$('stop').disabled=!running;$('inject').disabled=!running;$('pause').disabled=!running;$('advance').disabled=!running||current.config.preset!=='interactive';$('cleanup').disabled=!current||running;$('mark').disabled=!current;$('waiting').textContent=current?.waitingFor||(current?.state==='PREPARED'?'Conturile sunt pregătite. Autentifică-te pe telefon cu Participant, apoi apasă Pornește în acest panou.':'');recoveryHelp();progressHelp();renderTotal();await credentials(current?.runId);if(version!==refreshVersion)return;if(!current){$('metrics').replaceChildren();$('checks').replaceChildren();$('achieved').textContent='';return}
 const total=current.config.preset==='total',interactive=current.config.preset==='interactive'||total;$('metrics').replaceChildren(metric((interactive?(current.readyActors??0):current.startedActors)+'/'+current.config.people,interactive?'Participanți autentificați':'Actori porniți / configurați'),metric(interactive?(current.paused?'Pauză':current.state==='RUNNING'?(current.waitingFor?'Rândul tău':'Lucrează'):current.state):current.activeActors+' (vârf '+current.peakActiveActors+')',total?'Roluri active: '+current.activeActors:interactive?'Scenariu ghidat':'Actori activi acum'),metric(current.httpRequests,interactive?'Cereri, inclusiv verificări periodice':'Cereri HTTP efective'),metric(current.unexpectedFailures,'Erori neașteptate'));
 $('achieved').textContent='Bilete emise: '+(current.achieved?.ticketsIssued??'—')+' · scanate: '+(current.achieved?.ticketsScanned??'—')+' · grupuri: '+(current.achieved?.groups??'—')+' · evenimente: '+(current.achieved?.events??'—')+' · promovări: '+(current.achieved?.promotions??'—')+' · cereri setup / trafic: '+current.setupRequests+' / '+current.trafficRequests;
 $('operations').replaceChildren(...Object.entries(current.operations).map(([name,o])=>{const row=document.createElement('tr');[name,o.count,o.expectedRejections,o.cancelled??0,o.failures,...[o.p50Ms,o.p95Ms,o.p99Ms].map(n=>n.toFixed(1)+' ms')].forEach(v=>row.append(text('td',v)));return row}));$('checks').replaceChildren(...groupedChecks(current.checks));$('log').replaceChildren(...current.log.slice(-60).map(e=>text('li',new Date(e.at).toLocaleTimeString()+' · '+e.step+' · '+e.state)));$('limits').replaceChildren(...current.limits.map(v=>text('li',v)));
}
form.addEventListener('submit',e=>{e.preventDefault();action('prepare',configuration())});$('preset').addEventListener('change',defaults);form.elements.model.addEventListener('change',scenarioHelp);$('start').onclick=()=>action('start',{owner:'web'});$('stop').onclick=()=>action('stop');$('cleanup').onclick=()=>action('cleanup');$('pause').onclick=()=>action('pause');$('mark').onclick=()=>action('mark');$('inject').onclick=()=>action('incident',{incident:form.elements.incident.value});$('advance').onclick=()=>action('advance-night');$('qr-button').onclick=showCameraQR;
function keepConnection(){if(current?.state==='RUNNING')void call('heartbeat',{}).catch(()=>{})}
(async()=>{try{presets=await call('presets');defaults();await refresh()}catch(e){$('notice').textContent=e.message}})();setInterval(()=>{keepConnection();refresh().catch(e=>{$('notice').textContent=e.message})},3000);
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible'){keepConnection();void refresh().catch(()=>{})}});
window.addEventListener('focus',keepConnection);

const commandLabels={event:'Creează eveniment',message:'Trimite mesaj',propose:'Propune ieșire',buy:'Cumpără bilet',scan:'Scanează bilete',offline:'Scanare offline',wardrobe:'Garderobă',abandon:'Checkout abandonat',session:'Login / logout API',reconnect:'Reconectare'};
const featureLabels={'auth.sessions':'Login și acces anonim','organizer.events':'Creare și publicare evenimente','organizer.posts':'Postări organizatori','organizer.promotions':'Promovări și confirmări','organizer.permissions':'Dashboard și permisiuni','groups.invitations':'Invitații în grup','groups.conversation':'Mesaje și răspunsuri','groups.proposals':'Propuneri și Flow Unic','groups.responses':'Răspunsuri personale','tickets.purchase':'Cumpărare și emitere','tickets.gifts':'Bilete oferite prietenilor','tickets.abandoned':'Checkout abandonat','scanner.online':'Scanare online','scanner.offline':'Pachet offline și sincronizare','wardrobe':'Predare și ridicare garderobă','discovery':'Descoperire evenimente','favorites':'Salvare evenimente','feed':'Feed și aprecieri','notifications':'Notificări în aplicație','profile':'Profil','friends':'Prietenii','admin':'Erori în admin','payments.external':'Stripe real / portofele','media.upload':'Încărcări AWS/S3','invoicing.external':'Facturi fiscale','device.ui':'Interfață / cameră pe dispozitiv','push.delivery':'Livrare push','account.lifecycle':'Activare / recuperare cont'};
function renderTotal(){
 const total=current?.config.preset==='total',running=current?.state==='RUNNING';
 $('total-interaction').hidden=!total;
 if(total&&$('run-progress').nextElementSibling!==$('total-interaction'))$('run-progress').after($('total-interaction')); 
 if(!$('commands').children.length)for(const[name,label]of Object.entries(commandLabels)){const button=text('button',label);button.dataset.command=name;button.onclick=()=>action('command',{action:name});$('commands').append(button)}
 for(const button of $('commands').children)button.disabled=!running||busy;
 $('command-state').textContent=current?.queuedCommands?'Comenzi în așteptare: '+current.queuedCommands:running?'Poți interacționa în aplicație sau cere o acțiune de aici.':'';
 $('stop').textContent=total?'Oprește și verifică':'Oprește traficul';$('pause').textContent=current?.paused?'Reia actorii':'Pauză actori';
 if(total&&running&&!['authentication','setup'].includes(current.phase)){$('progress-title').textContent=current.paused?'Total în pauză':'Total — ecosistem activ';$('waiting').textContent='Traficul continuă până îl oprești. Intră cu Participant, acceptă invitațiile din Friends și scrie în grup. Boții vor răspunde. La oprire se verifică rezultatele.'}
 const coverage=Object.entries(current?.coverage??{});$('coverage-section').hidden=!coverage.length;
 $('coverage').replaceChildren(...coverage.map(([name,c])=>{const row=text('div','',c.status.toLowerCase()),title=text('strong',featureLabels[name]??name),detail=text('span',(c.status==='PASS'?'Executat':c.status==='FAIL'?'Erori':c.status==='BLOCKED'?'Necesită test separat':c.status==='LIMITED'?'Limită API atinsă':'Neexecutat')+' · '+c.completed+' acțiuni'+(c.limited?' · '+c.limited+' limitate':'')+(c.failed?' · '+c.failed+' eșuate':''));row.append(title,detail);if(c.detail)row.append(text('small',c.detail));return row}));
 const activity=current?.activity??[];$('activity-section').hidden=!activity.length;
 $('activity').replaceChildren(...activity.slice(-35).reverse().map(a=>{const row=text('li',''),title=text('strong',a.actor),detail=text('span',a.action);row.append(title,detail,text('time',new Date(a.at).toLocaleTimeString()));return row}));
}
