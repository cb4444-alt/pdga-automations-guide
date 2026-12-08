/* Standalone, read-only public viewer. No extension or PDGA credentials. */
(() => {
  'use strict';
  const base='https://www.pdga.com',prefix='course-traffic-web:',listeners=new Set(),memory=new Map(),cache=new Map();
  const $=id=>document.getElementById(id),message=(text='',error=false)=>{$('message').textContent=text;$('message').classList.toggle('error',error);};
  let events=[],filter='all',controller=null,lookup=null,listVersion=0,activeEvent='',dark=true;
  function read(key){try{const value=localStorage.getItem(prefix+key);return value===null?memory.get(key):JSON.parse(value);}catch{return memory.get(key);}}
  async function write(values){const changes={};for(const [key,value]of Object.entries(values)){const oldValue=read(key);memory.set(key,value);try{localStorage.setItem(prefix+key,JSON.stringify(value));}catch{/* Keep the current session usable when storage is full or disabled. */}changes[key]={oldValue,newValue:value};}for(const fn of listeners)fn(changes,'local');}
  const storage={local:{async get(keys){const list=typeof keys==='string'?[keys]:Array.isArray(keys)?keys:[];return Object.fromEntries(list.map(key=>[key,read(key)]));},set:write},onChanged:{addListener(fn){listeners.add(fn);},removeListener(fn){listeners.delete(fn);}}};
  window.addEventListener('storage',event=>{if(!event.key?.startsWith(prefix))return;try{const changes={[event.key.slice(prefix.length)]:{oldValue:JSON.parse(event.oldValue),newValue:JSON.parse(event.newValue)}};for(const fn of listeners)fn(changes,'local');}catch{}});
  function applyTheme(){document.body.classList.toggle('light',!dark);$('theme').setAttribute('aria-pressed',String(dark));$('theme').textContent=dark?'Dark mode':'Light mode';}
  dark=read('courseTrackerDarkMode')!==false;applyTheme();$('theme').onclick=()=>{dark=!dark;applyTheme();write({courseTrackerDarkMode:dark});};
  listeners.add(changes=>{if(changes.courseTrackerDarkMode){dark=changes.courseTrackerDarkMode.newValue!==false;applyTheme();}});
  async function publicFetch(address,options={}){
    const url=new URL(address,base);
    if(url.origin!==base||!(/^\/api\/v1\//.test(url.pathname)||/^\/apps\/tournament\/live-api\/live_results_fetch_(?:event|round|updated_round_scores|standings)$/.test(url.pathname)))throw Error('Only public PDGA scoring requests are supported.');
    const key=url.href,metadata=/\/overview$|\/live-rounds$|\/live-layouts$|live_results_fetch_event$|\/current-events\/|\/event-listing$/.test(url.pathname),hit=cache.get(key);
    if(metadata&&hit&&Date.now()-hit.at<300000)return new Response(hit.body,{status:200,headers:{'Content-Type':'application/json'}});
    let response;try{response=await fetch(url.href,{...options,credentials:'omit',signal:options.signal||AbortSignal.timeout(25000)});}catch(error){if(error.name==='AbortError')throw error;throw Error('Could not reach PDGA Live. Check your connection and try again.');}
    if(metadata&&response.ok){const body=await response.clone().text();cache.set(key,{at:Date.now(),body});}
    return response;
  }
  async function json(path,signal){const response=await publicFetch(base+path,{signal});if(!response.ok)throw Error(response.status===429?'PDGA is limiting requests. Please wait before trying again.':'PDGA returned HTTP '+response.status+'. Please try again.');return response.json();}
  function eventId(value){const text=value.trim();if(/^[1-9]\d{0,7}$/.test(text))return text;try{const url=new URL(text);if(url.origin===base)return url.pathname.match(/^\/(?:tour\/event|live\/event|apps\/tournament\/manager)\/([1-9]\d{0,7})(?:\/|$)/)?.[1]||'';}catch{}return '';}
  function localDate(){const now=new Date();return now.getFullYear()+'-'+String(now.getMonth()+1).padStart(2,'0')+'-'+String(now.getDate()).padStart(2,'0');}
  function scheduledToday(event){return String(event.startDate).slice(0,10)<=localDate()&&String(event.endDate||event.startDate).slice(0,10)>=localDate();}
  function dateLabel(value){const date=String(value||'').slice(0,10);return /^\d{4}-\d\d-\d\d$/.test(date)?new Intl.DateTimeFormat(undefined,{month:'short',day:'numeric',year:'numeric',timeZone:'UTC'}).format(new Date(date+'T12:00:00Z')):'Date unavailable';}
  function renderEvents(){
    const query=$('event-search').value.trim().toLocaleLowerCase(),matches=events.filter(e=>(filter!=='today'||scheduledToday(e))&&(filter!=='league'||e.tier==='L')&&(!query||[e.officialName,e.tournId,e.city,e.state,e.countryISO].join(' ').toLocaleLowerCase().includes(query))).sort((a,b)=>Number(scheduledToday(b))-Number(scheduledToday(a))||String(b.startDate).localeCompare(String(a.startDate))||a.officialName.localeCompare(b.officialName));
    const list=$('event-list');list.replaceChildren();$('event-count').textContent=matches.length+' '+(matches.length===1?'event':'events');
    if(!matches.length){const note=document.createElement('p');note.className='hint';note.textContent='No matching events. Enter an event ID or press Find event to search PDGA by name.';list.append(note);return;}
    for(const event of matches){const card=document.createElement('button');card.className='event-card';card.type='button';const top=document.createElement('span');top.className='event-top';const tag=document.createElement('span');tag.className='event-tag'+(scheduledToday(event)?' today':'');tag.textContent=scheduledToday(event)?'Scheduled today':String(event.startDate).slice(0,10)>localDate()?'Upcoming':'Recent';const id=document.createElement('span');id.className='event-id';id.textContent='#'+event.tournId;top.append(tag,id);const name=document.createElement('strong');name.textContent=event.officialName;const location=document.createElement('span');location.className='event-meta';location.textContent=[event.city,event.state,event.countryISO].filter(Boolean).join(', ');const date=document.createElement('span');date.className='event-meta';date.textContent=dateLabel(event.startDate)+(String(event.endDate).slice(0,10)!==String(event.startDate).slice(0,10)?' – '+dateLabel(event.endDate):'')+' · '+(event.tier==='L'?'League':event.tier?event.tier+' tier':'PDGA event');card.append(top,name,location,date);card.onclick=()=>openEvent(String(event.tournId));list.append(card);}
  }
  function validEvents(data){if(!Array.isArray(data))throw Error('PDGA did not return an event list.');return data.filter(e=>/^[1-9]\d{0,7}$/.test(String(e.tournId))&&typeof e.officialName==='string');}
  async function loadEvents(name=''){
    const version=++listVersion;$('reload').disabled=true;message(name?'Searching PDGA events…':'Finding live and recent events…');
    try{let rows,partial=false;if(name)rows=validEvents(await json('/api/v1/feat/event-listing?eventName='+encodeURIComponent(name)));else{const results=await Promise.allSettled([json('/api/v1/feat/current-events/tournaments'),json('/api/v1/feat/current-events/leagues')]);if(results.every(r=>r.status==='rejected'))throw results[0].reason;partial=results.some(r=>r.status==='rejected');rows=results.flatMap(r=>r.status==='fulfilled'?validEvents(r.value):[]);}if(version!==listVersion)return;events=[...new Map(rows.map(e=>[String(e.tournId),e])).values()];renderEvents();message(partial?'Some event listings could not be loaded. Available events are shown.':'');}catch(error){if(version===listVersion)message(error.message,true);}finally{if(version===listVersion)$('reload').disabled=false;}
  }
  function closeEvent(updateUrl=true){lookup?.abort();lookup=null;controller?.stop();controller=null;activeEvent='';$('viewer').hidden=true;$('discovery').hidden=false;document.body.classList.remove('has-event');document.title='Course Traffic';if(updateUrl)history.pushState({},'',location.pathname);message();}
  async function openEvent(id,requestedRound=''){
    if(!/^[1-9]\d{0,7}$/.test(id)){message('Enter a valid PDGA event ID.',true);return;}
    closeEvent(false);const operation=lookup=new AbortController();message('Opening event '+id+'…');$('find').disabled=true;
    try{
      const payload=await json('/apps/tournament/live-api/live_results_fetch_event?TournID='+id,operation.signal),event=payload?.data;
      if(String(event?.TournamentId)!==id)throw Error('That event could not be found in PDGA Live.');if(operation.signal.aborted)return;
      const round=requestedRound||String(event.LatestRound||1);if(!/^\d{1,2}$/.test(round))throw Error('No playable round was found.');
      activeEvent=id;$('viewer').hidden=false;$('discovery').hidden=true;document.body.classList.add('has-event');$('pdga-link').href=base+'/live/event/'+id+'/leaders?round='+round;history.replaceState({},'',location.pathname+'?event='+id+'&round='+round);
      const defaults={preferences:{showCourseTrackerControls:true},courseTrackerDarkMode:dark,courseTrackerMapWidth:read('courseTrackerMapWidth')||Math.min(620,Math.max(250,innerWidth-48))};for(const [key,value]of Object.entries(defaults))if(read(key)===undefined)memory.set(key,value);
      controller=PDGACourseTracker.start({storage,runtime:{getURL:path=>new URL('assets/'+path,document.baseURI).href}},{address:base+'/live/event/'+id+'/leaders?round='+round,round,popup:true,publicOnly:true,fetchPage:publicFetch});
      const host=document.querySelector('[data-pdga-course-tracker]');$('track-mount').append(host);const style=document.createElement('style');style.textContent=':host{position:relative!important;inset:auto!important;display:block!important;z-index:auto!important;width:100%!important}article{width:100%!important;height:auto!important;min-height:180px!important;max-height:none!important;border-radius:0}main{max-height:none!important;overflow:auto;display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,var(--course-map-width,620px)),var(--course-map-width,620px)));gap:16px;padding:12px}main>section{min-width:0}main>:not(section){grid-column:1/-1}header{padding:12px;gap:8px;touch-action:auto}header button,header select,footer select,footer button{min-height:36px}footer{padding:12px;font-size:12px!important;gap:10px!important}footer label{font-size:12px!important}header strong{display:flex!important;align-items:center;flex:1 0 100%!important;gap:8px}header label{display:inline-flex!important;align-items:center;gap:5px;margin:0;font-size:12px!important}header select{min-width:110px}:host([data-dark]) a{color:#9ac7ff!important}[data-event-name]{font-size:18px!important;padding:16px!important}.analysis-card{max-width:calc(100vw - 24px)!important}';host.shadowRoot.append(style);
      host.shadowRoot.addEventListener('click',event=>{if(event.composedPath().some(node=>node.getAttribute?.('aria-label')==='Close course traffic'))closeEvent();});
      message();$('viewer').scrollIntoView({behavior:'smooth',block:'start'});
    }catch(error){if(error.name!=='AbortError')message(error.message,true);}finally{if(lookup===operation){lookup=null;$('find').disabled=false;}}
  }
  $('search-form').onsubmit=event=>{event.preventDefault();const value=$('event-search').value.trim(),id=eventId(value);if(id)openEvent(id);else if(value.length>=2)loadEvents(value);else message('Enter an event ID or at least two letters of its name.',true);};
  $('event-search').oninput=renderEvents;$('reload').onclick=()=>{cache.clear();loadEvents();};$('back').onclick=()=>{closeEvent();$('event-search').focus();};
  for(const button of document.querySelectorAll('[data-filter]'))button.onclick=()=>{filter=button.dataset.filter;for(const other of document.querySelectorAll('[data-filter]'))other.setAttribute('aria-pressed',String(other===button));renderEvents();};
  window.addEventListener('popstate',()=>{const params=new URLSearchParams(location.search);if(params.get('event'))openEvent(params.get('event'),params.get('round')||'');else closeEvent(false);});window.addEventListener('pagehide',()=>{lookup?.abort();controller?.stop();});
  const params=new URLSearchParams(location.search);if(params.get('event'))openEvent(params.get('event'),params.get('round')||'');else loadEvents();
  globalThis.CourseTrafficWeb={eventId,scheduledToday,validEvents,publicFetch,openEvent,closeEvent,storage};
})();
