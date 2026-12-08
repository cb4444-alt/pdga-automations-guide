(() => {
  const clean=value=>String(value||'').replace(/\s+/g,' ').trim();
  function createReader({fetchPage=(...args)=>fetch(...args),minimumInterval=500,now=()=>Date.now(),pause=(ms,signal)=>new Promise((resolve,reject)=>{
    const abort=()=>{clearTimeout(timer);signal?.removeEventListener('abort',abort);reject(new DOMException('Stopped','AbortError'));};
    const timer=setTimeout(()=>{signal?.removeEventListener('abort',abort);resolve();},ms);
    signal?.addEventListener('abort',abort,{once:true});if(signal?.aborted)abort();
  })}={}){
    let nextRequest=0,startQueue=Promise.resolve();
    const reserve=async(signal,start)=>{
      const previous=startQueue;let release;startQueue=new Promise(resolve=>{release=resolve;});
      await previous;
      try{
        if(signal?.aborted)throw new DOMException('Stopped','AbortError');
        while(nextRequest>now()){await pause(nextRequest-now(),signal);if(signal?.aborted)throw new DOMException('Stopped','AbortError');}
        nextRequest=now()+minimumInterval;
        return {pending:start()};
      }finally{release();}
    };
    return async(url,signal,notify=()=>{})=>{
      for(let attempt=0;attempt<4;attempt++){
        if(signal?.aborted)throw new DOMException('Stopped','AbortError');
        const request=new AbortController(),abort=()=>request.abort();signal?.addEventListener('abort',abort,{once:true});
        let timeout,response,html;
        try{const reserved=await reserve(signal,()=>{timeout=setTimeout(abort,25000);return fetchPage(url,{credentials:'include',cache:'no-store',signal:request.signal});});response=await reserved.pending;if(response.ok)html=await response.text();}
        catch(error){if(request.signal.aborted&&!signal?.aborted)throw new Error('Tournament Manager took too long to respond. Please try again.');throw error;}
        finally{clearTimeout(timeout);signal?.removeEventListener('abort',abort);}
        if(response.status===429){
          const header=response.headers?.get('Retry-After'),parsed=header&&(/^\d+(?:\.\d+)?$/.test(header.trim())?Number(header)*1000:Date.parse(header)-now());
          const delay=Math.max(10000*2**attempt,Number.isFinite(parsed)?parsed:0);
          nextRequest=Math.max(nextRequest,now()+delay);
          if(attempt===3||delay>120000)throw new Error(`Tournament Manager is temporarily limiting requests (HTTP 429). Try again in ${Math.ceil(delay/60000)} minute(s). This does not mean you are signed out.`);
          notify(`Tournament Manager is limiting requests. Waiting ${Math.ceil(delay/1000)} seconds before retrying (${attempt+1}/3)…`);continue;
        }
        if(!response.ok)throw new Error(response.status===401||response.status===403?`Tournament Manager denied access (HTTP ${response.status}). Check your sign-in and event permissions.`:`Tournament Manager returned HTTP ${response.status}. Please try again later.`);
        return {html,url:response.url};
      }
    };
  }
  function timestamp(text,year){
    const m=text.match(/^([A-Za-z]{3}) (\d{1,2})(?:,? (\d{4}))? @ (\d{1,2}):(\d{2})\s*(am|pm)$/i);if(!m)return null;
    const month=['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec'].indexOf(m[1].toLowerCase()),y=Number(m[3]||year),hour=Number(m[4]),minute=Number(m[5]);
    if(month<0||!y||hour<1||hour>12||minute>59)return null;
    const value=Date.UTC(y,month,Number(m[2]),hour%12+(m[6].toLowerCase()==='pm'?12:0),minute);
    if(new Date(value).getUTCMonth()!==month||new Date(value).getUTCDate()!==Number(m[2]))return null;
    return value;
  }
  function localClock(value,zone){
    if(!Number.isFinite(value)||!zone)return value;
    const p=Object.fromEntries(new Intl.DateTimeFormat('en-US',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(new Date(value)).map(p=>[p.type,p.value]));
    return Date.UTC(+p.year,+p.month-1,+p.day,+p.hour,+p.minute);
  }
  async function timingZone(event,request=fetch,signal){
    const response=await request(`https://www.pdga.com/api/v1/feat/tournament/${event}/overview`,{signal,credentials:'include'});
    if(!response.ok)throw new Error('Event time zone could not be read.');const data=await response.json();
    if(String(data.tournId)!==String(event))throw new Error('Event time zone response did not match.');
    const zone=data.timeZone||(data.latitude!=null&&data.longitude!=null&&typeof tzlookup==='function'?tzlookup(Number(data.latitude),Number(data.longitude)):null);
    if(!zone)throw new Error('Event time zone is unavailable.');new Intl.DateTimeFormat('en-US',{timeZone:zone}).format();return zone;
  }
  function parse(html,url,event,round,zone){
    const u=new URL(url),path=`/apps/tournament/manager/${event}/round_scorecards`;
    if(u.origin!=='https://www.pdga.com'||u.pathname!==path||u.searchParams.get('round')!==String(round))throw new Error('Tournament Manager redirected the lookup. Sign in and verify the event and round.');
    const doc=new DOMParser().parseFromString(html,'text/html');
    if(doc.querySelector('input[type=password]')||!doc.querySelector('.nav.division'))throw new Error('The Scorecards page could not be read. Check Tournament Manager access.');
    const year=doc.title.match(/\([^)]*\b(20\d{2})\)/)?.[1];
    const links=[...doc.querySelectorAll('.nav.division a[href]')].map(a=>new URL(a.getAttribute('href'),url)).filter(v=>v.origin===u.origin&&v.pathname===path&&v.searchParams.get('round')===String(round)).map(v=>v.href);
    const division=u.searchParams.get('division')||clean(doc.querySelector('.nav.division strong')?.textContent),cards=[];
    for(const table of doc.querySelectorAll('table.tm-scorecard')){
      if(table.querySelector('[name=restore_scorecard_id]'))continue;
      const id=table.querySelector('[name=delete_scorecard_id]')?.value;
      if(!id)throw new Error('A scorecard could not be identified safely.');
      const players=[...new Set([...table.querySelectorAll('.tm-scorecard-player')].map(el=>clean(el.textContent)))].sort();
      const author=clean(table.querySelector('.tm-scorecard-meta-content span')?.textContent),text=clean(table.querySelector('.tm-scorecard-start')?.textContent);
      const match=label=>text.match(new RegExp(label+'\\s+([A-Za-z]{3} \\d{1,2}(?:,? \\d{4})? @ \\d{1,2}:\\d{2}\\s*(?:am|pm))','i'))?.[1];
      if(!players.length)throw new Error('A scorecard has no identifiable players.');
      const tee=text.split(/Started/i)[0].trim(),unzoned=!/^\d{1,2}:\d{2}\s*(?:am|pm)?\s+[A-Z]{2,5}\b/i.test(tee);
      const clock=value=>unzoned&&zone?localClock(value,zone):value;
      const start=clock(timestamp(match('Started')||'',year)),end=clock(timestamp(match('Submitted')||'',year));
      const assigned=tee.match(/^(\d{1,2}):(\d{2})\s*(am|pm)?(?:\s+[A-Z]{2,5})?\s*[·\u00b7]/i);
      let scheduledStart=null;
      if(assigned&&Number(assigned[2])<60&&Number(assigned[1])<(assigned[3]?13:24)&&(!assigned[3]||Number(assigned[1])>0)){
        const reference=start??end;
        if(reference!==null){const date=new Date(reference),hour=assigned[3]?Number(assigned[1])%12+(assigned[3].toLowerCase()==='pm'?12:0):Number(assigned[1]);scheduledStart=Date.UTC(date.getUTCFullYear(),date.getUTCMonth(),date.getUTCDate(),hour,Number(assigned[2]));
          if(scheduledStart-reference>12*3600000)scheduledStart-=86400000;
        }
      }
      const recordedHoles=Math.max(0,...[...table.querySelectorAll('tr')].filter(row=>row.querySelector('.tm-scorecard-player')).map(row=>[...row.querySelectorAll('td.tm-scorecard-hole')].filter(cell=>/^\d+$/u.test(clean(cell.textContent))&&Number(clean(cell.textContent))>0&&Number(clean(cell.textContent))<888).length));
      cards.push({id,players,author,recordedHoles,start,end,scheduledStart,needsTimeZone:unzoned&&!zone&&!!assigned,startingHole:tee.match(/\bHole\s+([\w-]+)/i)?.[1]||'',tee,division,url});
    }
    const eventName=clean(doc.title).replace(/^Scorecards\s*[·|]\s*.*?Round\s+\d+\s*[·|]\s*/i,'').replace(/\s*[·|]\s*PDGA Tournament Manager.*$/i,'').replace(/\s*\([^)]*20\d{2}\)\s*$/,'');
    return {cards,links,eventName};
  }
  // Require a tight, strict majority before discarding a distant timestamp.
  // Compare starts and submissions independently, only within the same roster.
  function withoutOutliers(times){
    if(times.length<3)return times;
    const sorted=[...times].sort((a,b)=>a-b),clusters=[];
    for(let i=0;i<sorted.length;i++){
      const cluster=sorted.slice(i).filter(time=>time-sorted[i]<=10*60000);
      if(cluster.length>sorted.length/2)clusters.push(cluster);
    }
    if(!clusters.length)return times;
    const size=Math.max(...clusters.map(cluster=>cluster.length)),best=clusters.filter(cluster=>cluster.length===size);
    // Equally supported, different clusters do not establish a clear outlier.
    const cluster=best[0];
    if(best.some(candidate=>candidate[0]!==cluster[0]||candidate.at(-1)!==cluster.at(-1)))return times;
    return times.filter(time=>time>=cluster[0]&&time<=cluster.at(-1)||Math.min(...cluster.map(other=>Math.abs(time-other)))<30*60000);
  }
  function startTimes(cards,{completeCoverage=cards.every(c=>Number.isFinite(c.start))}={}){
    const starts=cards.map(c=>c.start).filter(Number.isFinite),usable=withoutOutliers(starts);
    const actualStart=usable.length?Math.min(...usable):null;
    const scheduled=[...new Set(cards.map(c=>c.scheduledStart).filter(Number.isFinite))],scheduledStart=scheduled.length===1?scheduled[0]:null;
    const allLate=completeCoverage&&starts.length>0&&scheduledStart!==null&&starts.every(t=>t>=scheduledStart+30*60000);
    return {actualStart,scheduledStart,start:scheduledStart!==null&&!allLate?scheduledStart:actualStart};
  }
  function groups(cards,{individual=false}={}){
    const unique=new Map(),cardDivisions=new Map();for(const card of cards){
      if(unique.has(card.id)&&JSON.stringify({...unique.get(card.id),division:'',url:''})!==JSON.stringify({...card,division:'',url:''}))throw new Error('A scorecard changed during the lookup. Read again.');
      unique.set(card.id,card);
      if(!cardDivisions.has(card.id))cardDivisions.set(card.id,new Set());
      if(card.division)cardDivisions.get(card.id).add(card.division);
    }
    const map=new Map();for(const card of unique.values()){
      const key=individual?card.id:JSON.stringify([...new Set(card.players)].sort());if(!map.has(key))map.set(key,[]);map.get(key).push(card);
    }
    const rows=[...map.values()].map(list=>{
      const players=list[0].players,starts=list.map(c=>c.start).filter(Number.isFinite),ends=list.map(c=>c.end).filter(Number.isFinite);
      const nameKey=name=>clean(name).toLocaleLowerCase();
      const recordedPlayers=new Set(list.filter(c=>Number.isFinite(c.start)).map(c=>nameKey(c.author)));
      const completeCoverage=individual?list.every(c=>Number.isFinite(c.start)):players.every(name=>recordedPlayers.has(nameKey(name)));
      const {actualStart,scheduledStart,start}=startTimes(list,{completeCoverage}),end=firstSubmission(ends);
      const scheduled=[...new Set(list.map(c=>c.scheduledStart).filter(Number.isFinite))];
      const holes=[...new Set(list.map(c=>c.startingHole).filter(Boolean))];
      const overlap=!individual&&[...unique.values()].some(c=>!list.includes(c)&&c.players.some(p=>players.includes(p)));
      let status=overlap?'Review grouping':starts.length<list.length?'Start time unavailable':ends.length<list.length?'In progress / submission coverage incomplete':end<start?'Review timestamps':'Submitted';
      if(start!==null&&end!==null&&end-start>86400000)status='Review timestamps';
      if(scheduled.length>1)status='Review scheduled times';
      if(list.some(c=>c.needsTimeZone))status='Event time zone unavailable';
      const minutes=!list.some(c=>c.needsTimeZone)&&start!==null&&end!==null&&end>=start?Math.round((end-start)/60000):null;
      return {...(individual?{cardId:list[0].id,scorekeeper:list[0].author}:{}),playerCount:players.length,players:players.join('; '),playerNames:players,scheduledStart,actualStart,startingHole:holes.length===1?holes[0]:holes.length?'? '+holes.join(' or '):'',division:[...new Set(list.flatMap(c=>[...cardDivisions.get(c.id)]))].sort().join(', '),start,end,playtime:minutes===null?'':`${Math.floor(minutes/60)}:${String(minutes%60).padStart(2,'0')}`,status,cards:list.length,url:list[0].url};
    });
    return rows.sort((a,b)=>(a.start??Infinity)-(b.start??Infinity)||a.players.localeCompare(b.players)).map((r,i)=>({group:i+1,...r}));
  }
  const display=value=>value===null?'':new Date(value).toISOString().slice(11,16);
  function firstSubmission(times){
    const sorted=times.filter(Number.isFinite).sort((a,b)=>a-b);
    if(!sorted.length)return null;
    // Two later submissions must agree within nine minutes to confirm an
    // isolated first submission more than nine minutes before both of them.
    if(sorted.length>=3&&sorted[1]-sorted[0]>9*60000&&sorted[2]-sorted[1]<=9*60000)return sorted[1];
    return sorted[0];
  }
  function rounds(html,event){
    const doc=new DOMParser().parseFromString(html,'text/html'),links=new Map(),result=[];
    for(const a of doc.querySelectorAll('a[href]')){
      const url=new URL(a.getAttribute('href'),'https://www.pdga.com');
      if(url.origin==='https://www.pdga.com'&&url.pathname===`/apps/tournament/manager/${event}/layouts`&&url.searchParams.has('round'))links.set(clean(a.textContent),url.searchParams.get('round'));
    }
    for(const block of doc.querySelectorAll('.layout-round')){
      const control=block.querySelector('[data-round]'),token=control?.dataset.round||block.querySelector('select.assignments-division')?.name.match(/\[([^\]]+)\]$/)?.[1];
      const label=clean(control?.dataset.roundLabel||block.querySelector('h3')?.textContent);
      const id=links.get(label)||token?.match(/^Rd(\d+)$/)?.[1];
      if(token&&label&&id&&!result.some(r=>r.id===id))result.push({id,token,label});
    }
    if(!result.length)throw new Error('No round names could be read from Layout Assignments.');
    return result;
  }
  function layouts(assignmentsHtml,coursesHtml,event,round,roundToken=`Rd${round}`){
    const assignments=new DOMParser().parseFromString(assignmentsHtml,'text/html'),courses=new DOMParser().parseFromString(coursesHtml,'text/html');
    if(assignments.querySelector('input[type=password]')||courses.querySelector('input[type=password]'))throw new Error('Sign in to Tournament Manager to read layout assignments.');
    const catalog=new Map();
    for(const row of courses.querySelectorAll('tr')){
      const link=row.querySelector('a[href*="layout_edit?"]');if(!link)continue;
      const url=new URL(link.getAttribute('href'),'https://www.pdga.com');
      if(url.origin!=='https://www.pdga.com'||url.pathname!==`/apps/tournament/manager/${event}/layout_edit`)continue;
      const id=url.searchParams.get('LayoutID'),course=clean(row.querySelector('td.course')?.textContent),layout=clean(row.querySelector('td.description')?.textContent);
      if(id&&course&&layout)catalog.set(id,{id,course,layout});
    }
    const divisions=new Map(),choices=new Map(),poolAssignments=new Map();
    for(const select of assignments.querySelectorAll('select.assignments-division')){
      const match=select.name.match(/^assignments\[([^\]]+)\]\[([^\]]+)\]\[([^\]]+)\]$/);
      if(!match||match[3]!==roundToken)continue;
      // Saved selection, not an unsaved browser edit or implicit first option.
      const id=select.querySelector('option[selected]')?.value||'';
      const entry=catalog.get(id);
      if(!entry)throw new Error(`The saved layout for ${match[1]}, round ${round}, could not be read. Check Layout Assignments in Tournament Manager.`);
      const pool=match[2]==='_'?'':match[2],key=JSON.stringify([match[1],pool]);
      if(poolAssignments.has(key)&&poolAssignments.get(key).layoutId!==id)throw new Error(`Conflicting saved layouts for ${match[1]}${pool?` Pool ${pool}`:''}.`);
      poolAssignments.set(key,{division:match[1],pool,layoutId:id,label:pool?`${match[1]} · Pool ${pool}`:match[1]});
      if(!divisions.has(match[1]))divisions.set(match[1],new Set());
      divisions.get(match[1]).add(id);choices.set(id,entry);
    }
    if(!choices.size)throw new Error(`No saved layout assignments were found for round ${round}. Check the event and round in Tournament Manager.`);
    const eventName=clean(assignments.title).replace(/^Layout Assignments\s*[·|]\s*/i,'').replace(/\s*[·|]\s*PDGA Tournament Manager.*$/i,'').replace(/\s*\([^)]*20\d{2}\)\s*$/,'');
    return {eventName,divisions,poolAssignments:[...poolAssignments.values()],choices:[...choices.values()].sort((a,b)=>a.course.localeCompare(b.course)||a.layout.localeCompare(b.layout))};
  }
  const playerKey=name=>clean(name).normalize('NFKC').toLowerCase();
  function livePlayerLayouts(data,event,division,round){
    if(String(data?.tournament?.tournId)!==String(event)||!Array.isArray(data.results))throw new Error('PDGA Live returned a different event or no player results.');
    const players=new Map();
    for(const item of data.results){
      const person=item.liveResult;if(!person||person.division!==division)continue;
      const name=playerKey([person.firstName,person.lastName].join(' '));if(!name)continue;
      for(const result of item.roundResults||[])if(String(result.round)===String(round)&&result.layoutId){
        const key=division+':'+name;if(!players.has(key))players.set(key,new Set());players.get(key).add(String(result.layoutId));
      }
    }
    return players;
  }
  function withLayouts(rows,assignments,selected,livePlayers=new Map()){
    const omitted=[];
    const result=rows.map(row=>{
      const ids=new Set();let uncertain=false;
      for(const division of row.division.split(',').map(clean)){
        const assigned=assignments.divisions.get(division);
        if(!assigned){uncertain=true;continue;}
        if(assigned.size!==1)uncertain=true;
        for(const id of assigned)ids.add(id);
      }
      if(uncertain&&ids.size>1&&livePlayers.size){
        const resolved=(row.playerNames||row.players.split(';').map(clean)).map(name=>{
          const matches=new Set(row.division.split(',').map(clean).flatMap(division=>[...(livePlayers.get(division+':'+playerKey(name))||[])])).values();
          return [...matches].filter(id=>ids.has(id));
        });
        if(resolved.length&&resolved.every(matches=>matches.length===1&&matches[0]===resolved[0][0])){ids.clear();ids.add(resolved[0][0]);uncertain=false;}
      }
      // An incomplete or conflicting Live match remains explicitly uncertain.
      if(ids.size&&![...ids].some(id=>selected.has(id)))return null;
      if(uncertain||ids.size!==1){
        const entries=assignments.choices.filter(choice=>ids.has(choice.id));
        if(!entries.length){omitted.push({group:row.group,division:row.division});return null;}
        const courses=[...new Set(entries.map(entry=>entry.course))];
        const labels=entries.map(entry=>entry.layout);
        return {...row,layoutId:null,layoutUncertain:true,course:courses.length===1?courses[0]:'? '+courses.join(' or '),layout:'? '+entries.map(entry=>labels.filter(label=>label===entry.layout).length>1?`${entry.course}: ${entry.layout}`:entry.layout).join(' or ')};
      }
      const id=[...ids][0],entry=assignments.choices.find(choice=>choice.id===id);
      return {...row,layoutId:id,course:entry.course,layout:entry.layout};
    }).filter(row=>row&&(row.layoutUncertain||selected.has(row.layoutId))).sort((a,b)=>a.course.localeCompare(b.course)||a.layout.localeCompare(b.layout)||(a.start??Infinity)-(b.start??Infinity)||a.group-b.group);
    for(const row of result){
      row.divisionLabel=row.division.split(',').map(clean).map(division=>{
        const ids=assignments.divisions.get(division)||new Set();
        const courses=new Set(assignments.choices.filter(choice=>ids.has(choice.id)).map(choice=>choice.course));
        if(courses.size<2)return division;
        const pools=[...new Set((assignments.poolAssignments||[]).filter(item=>item.division===division&&(!row.layoutId||item.layoutId===row.layoutId)).map(item=>item.pool).filter(Boolean))].sort();
        return pools.length===1&&row.layoutId?`${division} - Pool ${pools[0]}`:pools.length?`${division} - Pool ${pools.join(' or ')} (unconfirmed)`:`${division} - Pool unknown`;
      }).join(', ');
    }
    // Number cards chronologically across all layouts and divisions on a course.
    // withLayouts is called separately for each round, so each round starts over.
    const courseCounts=new Map(),rosterGroups=new Map();
    for(const row of [...result].sort((a,b)=>(a.start??Infinity)-(b.start??Infinity)||String(a.players).localeCompare(String(b.players)))){
      const key=JSON.stringify([row.course,(row.playerNames||row.players.split(';').map(clean)).slice().sort()]);
      if(!rosterGroups.has(key)){const number=(courseCounts.get(row.course)||0)+1;courseCounts.set(row.course,number);rosterGroups.set(key,number);}
      row.group=rosterGroups.get(key);
    }
    // Infer a shotgun only from a shared scheduled time on a confirmed course
    // and at least two different starting holes. Actual scorekeeping starts
    // may differ even when all groups were scheduled to start together.
    const courses=new Map();
    for(const row of result){if(!courses.has(row.course))courses.set(row.course,[]);courses.get(row.course).push(row);}
    for(const courseRows of courses.values()){
      const timed=courseRows.filter(row=>Number.isFinite(row.scheduledStart));
      const holes=new Set(timed.filter(row=>validHole(row.startingHole)).map(row=>row.startingHole));
      const times=new Set(timed.map(row=>row.scheduledStart));
      const available=courseRows.filter(row=>Number.isFinite(row.actualStart));
      const recordedHoles=new Set(available.filter(row=>validHole(row.startingHole)).map(row=>row.startingHole));
      const rosters=new Set(available.map(row=>JSON.stringify((row.playerNames||row.players.split(';').map(clean)).slice().sort())));
      // Different groups on different holes starting within fifteen minutes
      // of the average group start
      // establish a shotgun pattern, independently of scheduled times.
      // Duplicate scorekeepers from one roster are never separate evidence.
      const groupStarts=new Map();
      for(const row of available){
        const roster=JSON.stringify((row.playerNames||row.players.split(';').map(clean)).slice().sort());
        groupStarts.set(roster,Math.min(groupStarts.get(roster)??Infinity,row.actualStart));
      }
      const starts=[...groupStarts.values()],average=starts.length?starts.reduce((sum,time)=>sum+time,0)/starts.length:null;
      const clustered=rosters.size>=2&&recordedHoles.size>=2&&starts.every(time=>Math.abs(time-average)<=15*60000);
      const shotgun=!courseRows[0].course.startsWith('?')&&(holes.size>1&&times.size===1||clustered);
      const fieldStarts=withoutOutliers(starts);
      const fieldAverage=fieldStarts.length?Math.round(fieldStarts.reduce((sum,time)=>sum+time,0)/fieldStarts.length/60000)*60000:null;
      const scheduled=times.size===1?[...times][0]:null;
      const allLate=scheduled!==null&&fieldStarts.length>0&&fieldStarts.every(time=>time>=scheduled+30*60000);
      const fieldStart=scheduled!==null&&!allLate?scheduled:fieldAverage;
      for(const row of courseRows){
        row.shotgun=shotgun;
        if(shotgun){
          row.group=row.startingHole||'?';row.start=fieldStart;
          const minutes=Number.isFinite(fieldStart)&&Number.isFinite(row.end)&&row.end>=fieldStart?Math.round((row.end-fieldStart)/60000):null;
          row.playtime=minutes===null?'':`${Math.floor(minutes/60)}:${String(minutes%60).padStart(2,'0')}`;
          if(Number.isFinite(fieldStart)&&Number.isFinite(row.end)&&(row.end<fieldStart||row.end-fieldStart>86400000))row.status='Review timestamps';
        }
      }
    }
    result.sort(compareRows);
    result.omitted=omitted;return result;
  }
  const validHole=value=>/^[1-9]\d*(?:-?[a-z]+)?$/iu.test(value||'');
  function compareRows(a,b){
    const holeOrder=a.shotgun&&b.shotgun?(Number(!validHole(a.group))-Number(!validHole(b.group))||String(a.group).localeCompare(String(b.group),undefined,{numeric:true,sensitivity:'base'})):0;
    return (a.roundOrder??0)-(b.roundOrder??0)||a.course.localeCompare(b.course)||holeOrder||a.layout.localeCompare(b.layout)||(a.start??Infinity)-(b.start??Infinity)||String(a.group).localeCompare(String(b.group),undefined,{numeric:true});
  }
  function scorecardUrls(assignments,selected,event,round){
    return [...assignments.divisions].filter(([,ids])=>[...ids].some(id=>selected.has(id))).map(([division])=>`https://www.pdga.com/apps/tournament/manager/${event}/round_scorecards?round=${encodeURIComponent(round)}&division=${encodeURIComponent(division)}`);
  }
  function applyTraffic(rows,data,now=Date.now()){
    const T=globalThis.PDGACourseTracker,name=value=>clean(value).toLocaleLowerCase(),format=minutes=>`${Math.floor(minutes/60)}:${String(minutes%60).padStart(2,'0')}`;
    if(!T)throw Error('Course Traffic timing engine is unavailable.');
    const metrics=T.playTimeMetrics(data,now);
    for(const row of rows){
      const names=(row.playerNames||[]).map(name),matches=metrics.filter(m=>m.course===row.course&&names.length&&names.every(n=>m.players.includes(n)));
      if(matches.length!==1)continue;
      const m=matches[0];row.waitCaused=Number.isFinite(m.waitCaused)?m.waitCaused<1?0:Math.round(m.waitCaused):'';
      if(Number.isFinite(m.start))row.start=m.start;
      if(Number.isFinite(m.actualStart))row.actualStart=m.actualStart;
      if(Number.isFinite(m.end))row.end=m.end;
      if(Number.isFinite(m.minutes)){row.durationMs=m.minutes*60000;row.playtime=format(Math.round(m.minutes));row.status=m.pending?'Finished; scorecards not submitted':m.finished?'Submitted':row.status;}
    }
    return rows;
  }
  function addAverages(rows){
    const courses=new Map(),layouts=new Map(),divisions=new Map();
    const keys=row=>{
      const round=row.roundOrder??row.roundName??'';
      const course=row.course&&!row.course.startsWith('?')?JSON.stringify([round,row.course]):null;
      const layout=course&&!row.layoutUncertain&&row.layout?JSON.stringify([round,row.course,row.layoutId||row.layout]):null;
      const divisionKeys=[...new Set(String(row.division||'').split(',').map(clean).filter(Boolean))].map(division=>JSON.stringify([round,division]));
      return {course,layout,divisionKeys};
    };
    const add=(map,key,duration)=>{if(key===null)return;const value=map.get(key)||{sum:0,count:0};value.sum+=duration;value.count++;map.set(key,value);};
    const average=(map,key)=>{const value=map.get(key);if(!value)return '';const minutes=Math.round(value.sum/value.count/60000);return `${Math.floor(minutes/60)}:${String(minutes%60).padStart(2,'0')}`;};
    for(const row of rows){
      if(!Number.isFinite(row.start)||!Number.isFinite(row.end)||row.end<row.start)continue;
      const {course,layout,divisionKeys}=keys(row),duration=row.durationMs??(row.end-row.start);
      add(courses,course,duration);add(layouts,layout,duration);
      for(const key of divisionKeys)add(divisions,key,duration);
    }
    for(const row of rows){
      const {course,layout,divisionKeys}=keys(row);row.courseAverage=average(courses,course);row.layoutAverage=average(layouts,layout);
      row.divisionAverage=divisionKeys.map(key=>average(divisions,key)||(divisionKeys.length>1?'—':'')).join(', ');
    }
    return rows;
  }
  const columns=['Group (derived)','Round','Division','Average division playtime','Course','Average course playtime','Layout','Average layout playtime','Player names','Starting hole','Scheduled start','Actual start','Time used for calculation','Finish used','Players','Wait Caused (card-minutes)','Playtime'];
  const values=row=>[row.group,String(row.roundName||'').replace(/^Round\s+(\d+)$/i,'$1'),row.divisionLabel||row.division,row.divisionAverage||'',row.course||'',row.courseAverage||'',row.layout||'',row.layoutAverage||'',row.players,row.startingHole||'',display(row.scheduledStart??null),display(Object.hasOwn(row,'actualStart')?row.actualStart:row.start),display(row.start),display(row.end),row.playerCount,row.waitCaused??'',row.playtime];
  const reportColumns=individual=>individual?[...columns.slice(0,2),'Scorecard ID','Scorekeeper',...columns.slice(2)]:columns;
  const reportValues=(row,individual)=>{const result=values(row);return individual?[...result.slice(0,2),row.cardId||'',row.scorekeeper||'',...result.slice(2)]:result;};
  function eventInfo(html){
    const doc=new DOMParser().parseFromString(html,'text/html');
    const name=clean(doc.querySelector('h1#page-title,h1.page-title')?.textContent);
    const date=clean(doc.querySelector('.event-date,.tournament-date')?.textContent)||[...doc.querySelectorAll('li')].map(el=>clean(el.textContent)).find(t=>/^Dates?:\s*\S/i.test(t))||'';
    return {name,date:date.replace(/^Dates?:\s*/i,'')};
  }
  function exportText(rows,delimiter,metadata){
    const individual=metadata?.view==='individual'||rows.some(row=>Object.hasOwn(row,'cardId')),headings=reportColumns(individual);
    const header=metadata?[[metadata.name||'Event name unavailable',metadata.date||'Event date unavailable',`Event ID: ${metadata.event}`,`https://www.pdga.com/tour/event/${metadata.event}`,...Array(headings.length-4).fill('')]]:[];
    return [...header,headings,...rows.map(row=>reportValues(row,individual))].map(row=>row.map(value=>{let text=String(value);if(/^[=+@-]/.test(text))text="'"+text;return delimiter===','?'"'+text.replaceAll('"','""')+'"':text.replace(/[\t\r\n]/g,' ');}).join(delimiter)).join('\r\n');
  }
  function exportExcel(rows,metadata){
    const individual=metadata?.view==='individual'||rows.some(row=>Object.hasOwn(row,'cardId'));
    const data=[...(metadata?[[metadata.name||'Event name unavailable',metadata.date||'Event date unavailable',`Event ID: ${metadata.event}`,`https://www.pdga.com/tour/event/${metadata.event}`]]:[]),reportColumns(individual),...rows.map(row=>reportValues(row,individual))];
    const xml=value=>String(value??'').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/gu,'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
    const column=index=>{let name='';for(let n=index+1;n;n=Math.floor((n-1)/26))name=String.fromCharCode(65+(n-1)%26)+name;return name;};
    const sheet=data.map((row,r)=>`<row r="${r+1}">${row.map((value,c)=>`<c r="${column(c)}${r+1}" ${typeof value==='number'&&Number.isFinite(value)?`t="n"><v>${value}</v>`:`t="inlineStr"><is><t xml:space="preserve">${xml(value)}</t></is>`}</c>`).join('')}</row>`).join('');
    const files={
      '[Content_Types].xml':'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>',
      '_rels/.rels':'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>',
      'xl/workbook.xml':'<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Play Times" sheetId="1" r:id="rId1"/></sheets></workbook>',
      'xl/_rels/workbook.xml.rels':'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>',
      'xl/worksheets/sheet1.xml':`<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"/></sheetViews><sheetFormatPr defaultColWidth="22" defaultRowHeight="15"/><sheetData>${sheet}</sheetData></worksheet>`
    };
    // XLSX is an Open XML ZIP package. Stored entries need no external library.
    const encoder=new TextEncoder(),local=[],central=[];let offset=0;
    const header=(size,fields)=>{const bytes=new Uint8Array(size),view=new DataView(bytes.buffer);for(const [at,value,width] of fields)width===2?view.setUint16(at,value,true):view.setUint32(at,value,true);return bytes;};
    for(const [name,content] of Object.entries(files)){
      const path=encoder.encode(name),body=encoder.encode('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'+content);
      let crc=0xffffffff;for(const byte of body){crc^=byte;for(let bit=0;bit<8;bit++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);}crc=(crc^0xffffffff)>>>0;
      local.push(header(30,[[0,0x04034b50,4],[4,20,2],[12,33,2],[14,crc,4],[18,body.length,4],[22,body.length,4],[26,path.length,2]]),path,body);
      central.push(header(46,[[0,0x02014b50,4],[4,20,2],[6,20,2],[14,33,2],[16,crc,4],[20,body.length,4],[24,body.length,4],[28,path.length,2],[42,offset,4]]),path);
      offset+=30+path.length+body.length;
    }
    const directorySize=central.reduce((sum,part)=>sum+part.length,0),count=Object.keys(files).length;
    return new Blob([...local,...central,header(22,[[0,0x06054b50,4],[8,count,2],[10,count,2],[12,directorySize,4],[16,offset,4]])],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});
  }
  globalThis.PDGAPlayTimes={timingZone,localClock,firstSubmission,startTimes,timestamp,parse,groups,columns,values,reportColumns,reportValues,exportText,exportExcel,eventInfo,layouts,rounds,withLayouts,compareRows,applyTraffic,addAverages,livePlayerLayouts,scorecardUrls,createReader};
})();
