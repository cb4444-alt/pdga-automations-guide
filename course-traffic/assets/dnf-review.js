/* Potential DNFs are review suggestions, never automatic score changes. */
(() => {
  'use strict';
  const clean=value=>String(value??'').replace(/\s+/gu,' ').trim();
  const same=(a,b)=>clean(a).normalize('NFKC').toLocaleLowerCase()===clean(b).normalize('NFKC').toLocaleLowerCase();
  const rule='https://www.pdga.com/rules/competition-manual/506';
  const valid=value=>Number.isFinite(Number(value))&&Number(value)>0&&Number(value)<888;
  const code=value=>[888,999].includes(Number(value));
  function reportPending(doc,event){
    if(/please\s+re-submit\s+the\s+(?:event|league)\s+report\s+to\s+publish\s+changes/i.test(doc.body?.textContent||''))return true;
    return [...doc.querySelectorAll('a[href]')].some(link=>{if(!/\bre[\s\u2010-\u2015-]*submit\s+(?:the\s+)?(?:event|league)\s+report\b/i.test(link.textContent))return false;try{const target=new URL(link.getAttribute('href'),'https://www.pdga.com');return target.origin==='https://www.pdga.com'&&target.pathname===`/apps/tournament/manager/${event}/certification`;}catch{return false;}});
  }
  const restoreValue=(player,backup)=>backup!==undefined&&!code(backup)?backup:player?.holes?.length&&player.holes.every(h=>valid(player.holeScores?.[h.label]))?player.holes.reduce((n,h)=>n+Number(player.holeScores[h.label]),Number(player.penalties)||0):null;
  function emptyLayoutPlayer(overview,result,person){
    const layout=overview.liveLayouts.find(l=>String(l.layoutId)===String(result.layoutId));if(!layout)return null;
    return {name:clean(person.firstName+' '+person.lastName),layout:layout.name,penalties:0,holeScores:{},holes:(layout.liveLayoutDetails||[]).map((h,i)=>({label:String(h.label||i+1),par:Number(h.par)||null,parKnown:Number(h.par)>0,length:Number(h.length)||null,units:layout.units||'ft'}))};
  }
  function ordered(player,group){
    const holes=player.holes||[];let start=holes.findIndex(h=>String(h.label)===String(group.start));
    if(start<0)start=holes.findIndex(h=>String(h.label)===String(group.start||'').replace(/[A-Z]$/i,''));
    if(start<0)start=0;return holes.slice(start).concat(holes.slice(0,start));
  }
  function warningFor(player,group,round){
    const holes=ordered(player,group),scores=player.holeScores||{};
    if(holes.length<2||[888,999].includes(Number(player.roundTotal)))return null;
    const present=holes.map(h=>valid(scores[h.label])),last=present.lastIndexOf(true),missing=holes.slice(last+1);
    const peers=(group.players||[]).filter(p=>p!==player&&(p.holes||[]).some(h=>valid(p.holeScores?.[h.label])));
    const peersDone=peers.length>0&&peers.every(p=>(p.holes||[]).length>0&&p.holes.every(h=>valid(p.holeScores?.[h.label])));
    const high=[];for(let i=holes.length-1;i>=0;i--){const h=holes[i];if(!valid(scores[h.label])||h.parKnown===false||!Number.isFinite(h.par)||Number(scores[h.label])<h.par+4)break;high.unshift(h);}
    // Two unscored holes behind every scoring cardmate distinguishes a possible mid-round withdrawal from a single delayed entry.
    const peersContinued=missing.length>=2&&peers.length>0&&peers.every(p=>missing.slice(0,2).every(h=>valid(p.holeScores?.[h.label])));
    const blank=missing.length&&(peersDone||peersContinued)?missing:[],bad=high.length>=2?high:[];
    if(!blank.length&&!bad.length)return null;
    const reasons=[];if(blank.length)reasons.push(last<0?'No scores recorded; cardmates '+(peersDone?'finished':'recorded at least 2 holes')+' (possible DNF or no-show)':peersDone?`${blank.length} finishing hole${blank.length===1?'':'s'} blank; cardmates finished`:'Scores stopped; cardmates recorded at least 2 more holes (possible mid-round DNF)');if(bad.length)reasons.push(`${bad.length} consecutive finishing holes at par+4 or worse`);
    return {key:String(player.resultId)+':'+round,resultID:String(player.resultId),name:player.name,division:player.division,round:Number(round),layout:player.layout,start:group.start,groupKey:group.key,penalties:Number(player.penalties)||0,reason:reasons.join('; '),holes:holes.map(h=>({label:h.label,par:h.par,length:h.length,units:h.units,score:valid(scores[h.label])?Number(scores[h.label]):null,flag:blank.includes(h)?'blank':bad.includes(h)?'par+4':''}))};
  }
  function detectCourse(course,round){return course.groups.flatMap(group=>group.players.map(p=>warningFor(p,group,round)).filter(Boolean).map(row=>({...row,course:course.name})));}
  function statusFor(player,group,round){if([888,999].includes(Number(player.roundTotal)))return {symbol:'DNF',text:'Recorded '+player.roundTotal+' in Tournament Manager for this round.'};const warning=warningFor(player,group,round);return warning?{symbol:'DNF?',text:warning.reason+'. Possible DNF only; review in Tournament Manager.'}:player.keeperStatus;}
  function holeChips(doc,parent,warning){
    const colors=doc.createElement('style');colors.textContent='.dnf-holes{--dnf-warning-bg:#ffdb95;--dnf-warning-ink:#683700}html[data-pdga-site-dark] .dnf-holes,:host([data-dark]) .dnf-holes{--dnf-warning-bg:#584219;--dnf-warning-ink:#fff0b8}';parent.append(colors);
    const scored=warning.holes.filter(h=>valid(h.score)),total=scored.reduce((n,h)=>n+h.score,Number(warning.penalties)||0),relative=total-scored.reduce((n,h)=>n+h.par,0),format=n=>n===0?'E':n>0?'+'+n:String(n),summary=doc.createElement('p');
    const official=warning.currentCode??warning.roundScore,roundText=official===null||official===''?'Blank':official===undefined?'Unavailable':String(official);
    summary.textContent=`Round score: ${roundText} \u00b7 Hole-score total: ${scored.length?total:'No scores recorded'}${scored.length?' ('+format(relative)+(scored.length<warning.holes.length?' through '+scored.length+' holes':'')+')':''}`;parent.append(summary);
    const scroll=doc.createElement('div');scroll.className='dnf-score-scroll';scroll.style.cssText='max-width:100%;overflow:auto';const strip=doc.createElement('table');strip.className='dnf-holes';strip.setAttribute('aria-label','Hole scores in playing order');strip.style.cssText='border-collapse:collapse;font-size:14px;white-space:nowrap;width:max-content!important;table-layout:auto!important;margin:12px 0';
    const totalPar=warning.holes.reduce((n,h)=>n+(Number(h.par)||0),0),distanceUnit=h=>/^(m|metres?|meters?)$/i.test(h.units||'')?'m':'ft';
    for(const title of ['Hole','Par','Score','Score +/-']){
      const row=doc.createElement('tr'),heading=doc.createElement('th');heading.textContent=title;heading.style.cssText='padding:5px 9px!important;text-align:center;border:1px solid #6b829a;white-space:nowrap;width:auto!important';row.append(heading);
      for(const h of warning.holes){
        const cell=doc.createElement('td'),flag=!!h.flag&&(title==='Score'||title==='Score +/-');cell.className='dnf-hole'+(flag?' dnf-flag':'');cell.dataset.dnfHole=h.label;if(flag)cell.dataset.dnfReason=h.flag;
        cell.textContent=String(title==='Hole'?h.label:title==='Par'?h.par??'?':title==='Score'?h.score??'—':valid(h.score)?format(h.score-h.par):'—');
        cell.style.cssText='padding:5px 9px!important;text-align:center;border:1px solid #6b829a;width:auto!important;'+(flag?'background:var(--dnf-warning-bg)!important;color:var(--dnf-warning-ink)!important;font-weight:700':'');
        if((title==='Score'||title==='Score +/-')&&!valid(h.score)){cell.title='No score recorded';cell.setAttribute('aria-label','Hole '+h.label+': no score recorded');cell.dataset.noScore='';}
        if(title==='Hole'&&h.length>0){const distance=doc.createElement('small');distance.dataset.holeDistance='';distance.textContent=String(h.length);distance.title=h.length+' '+distanceUnit(h);distance.style.cssText='display:block;font-size:9px!important;line-height:1.2;font-weight:normal;color:inherit;opacity:.8;white-space:nowrap;margin-top:2px';cell.append(distance);}
        if(title==='Hole'&&warning.start&&String(h.label)===String(warning.start))cell.style.cssText+=';outline:3px solid #5797d2;outline-offset:-3px';
        row.append(cell);
      }
      const totalCell=doc.createElement('td');totalCell.dataset.holeTotal='';totalCell.textContent=title==='Hole'?'Tot':title==='Par'?String(totalPar):title==='Score'?scored.length?String(total):'—':scored.length?format(relative):'—';totalCell.style.cssText='padding:5px 9px!important;text-align:center;font-weight:700;border:1px solid #6b829a;border-left:2px solid #6b829a;width:auto!important';if(scored.length<warning.holes.length&&title!=='Hole'&&title!=='Par')totalCell.title='Recorded scores only; blank holes are not treated as zero';row.append(totalCell);strip.append(row);
    }
    if(!scored.length){const note=doc.createElement('p');note.textContent='No hole scores recorded.';parent.append(note);}scroll.append(strip);parent.append(scroll);
  }
  function context(address){try{const u=new URL(address);return u.origin==='https://www.pdga.com'?u.pathname.match(/^\/apps\/tournament\/manager\/([1-9]\d*)(?:\/|$)/)?.[1]||'':'';}catch{return '';}}
  function playerEditor(doc,address,request,verifying=false){
    const u=new URL(address),path=`/apps/tournament/manager/${request.event}/player_round_edit`;
    if(u.origin!=='https://www.pdga.com'||![path,path+'.php'].includes(u.pathname)||u.searchParams.get('resultID')!==request.resultID)throw Error('The player editor address changed.');
    const forms=[...doc.forms].filter(form=>{const target=new URL(form.getAttribute('action')||address,address);return form.method.toLowerCase()==='post'&&target.origin===u.origin&&[path,path+'.php'].includes(target.pathname)&&target.searchParams.get('resultID')===request.resultID&&form.querySelector('[name=resultID]')?.value===request.resultID&&same(form.querySelector('h3')?.textContent,request.name+' · '+request.division)&&same(form.querySelector('td.name')?.textContent,request.name);});
    if(forms.length!==1)throw Error('Could not verify the exact player and division. No change was submitted.');
    const form=forms[0],buttons=[...form.querySelectorAll('input[type=submit],button[type=submit]')].filter(b=>!b.disabled&&same(b.value||b.textContent,'Update'));
    const inputs=[...form.querySelectorAll('input')].filter(input=>/^roundScores\[Rd\d+\]$/.test(input.name));
    if(buttons.length!==1)throw Error('Could not identify the player score Update button.');
    for(const change of request.changes){if(!code(change.value)&&!(change.restore===true&&code(change.originalCode)&&(change.value===''||Number.isInteger(Number(change.value))&&Number(change.value)>0&&Number(change.value)<888)))throw Error('Choose 999, 888, or a verified restoration for each selected round.');const matching=inputs.filter(i=>i.name===`roundScores[Rd${change.round}]`);if(matching.length!==1||matching[0].disabled||matching[0].readOnly||!/^\d*$/.test(matching[0].value))throw Error('The selected round score is unavailable.');if(!verifying&&change.originalCode!==undefined&&matching[0].value!==String(change.originalCode))throw Error('The DNF code changed since the scan. Refresh before changing it.');}
    return {form,inputs,button:buttons[0],signature:JSON.stringify(inputs.map(i=>[i.name,i.value]))};
  }
  async function getPage(address,fetcher=fetch){const response=await fetcher(address,{credentials:'same-origin',cache:'no-store',signal:AbortSignal.timeout(20000)});if(!response.ok||response.url.replace(/\.php(?=\?|$)/,'')!==address)throw Error('Tournament Manager could not be read. Check that you are signed in.');return new DOMParser().parseFromString(await response.text(),'text/html');}
  async function prepare(request,fetcher=fetch){const address=`https://www.pdga.com/apps/tournament/manager/${request.event}/player_round_edit?resultID=${request.resultID}`,doc=await getPage(address,fetcher),editor=playerEditor(doc,address,request);return {request,address,signature:editor.signature};}
  async function savePrepared(prepared,fetcher=fetch){
    const {request,address}=prepared,doc=await getPage(address,fetcher),editor=playerEditor(doc,address,request);
    if(editor.signature!==prepared.signature)throw Error(`${request.name}: round scores changed after preparation. Refresh and review again. No save was submitted.`);
    const changes=request.changes.filter(c=>editor.inputs.find(i=>i.name===`roundScores[Rd${c.round}]`).value!==String(c.value));if(!changes.length)return {saved:true,unchanged:true};
    for(const c of changes){const input=editor.inputs.find(i=>i.name===`roundScores[Rd${c.round}]`);if(code(input.value)&&c.originalCode===undefined)throw Error(`${request.name}: round ${c.round} already has a DNF code. Refresh and review it before changing it.`);input.value=String(c.value);}
    const form=editor.form,body=new FormData(form);if(editor.button.name)body.append(editor.button.name,editor.button.value);
    for(const c of changes)if(body.getAll(`roundScores[Rd${c.round}]`).length!==1||body.get(`roundScores[Rd${c.round}]`)!==String(c.value))throw Error('The selected score was excluded from the form. No save was submitted.');
    let submitError,reportRequired=false;try{const response=await fetcher(new URL(form.getAttribute('action')||address,address).href,{method:'POST',body,credentials:'same-origin',cache:'no-store',signal:AbortSignal.timeout(20000)});if(!response.ok)submitError=Error('Tournament Manager did not confirm the submission.');if(typeof response.text==='function')reportRequired=reportPending(new DOMParser().parseFromString(await response.text(),'text/html'),request.event);}catch(error){submitError=error;}
    // A timed-out POST may have saved: verify once, and never repeat the POST.
    try{const freshDoc=await getPage(address,fetcher),fresh=playerEditor(freshDoc,address,request,true);reportRequired=reportRequired||reportPending(freshDoc,request.event);if(changes.every(c=>fresh.inputs.find(i=>i.name===`roundScores[Rd${c.round}]`).value===String(c.value)))return {saved:true,reportRequired};}catch(error){submitError??=error;}
    throw Object.assign(Error(`${request.name}: save could not be verified${submitError?': '+submitError.message:'.'}. The save was not repeated. Review the player editor before retrying.`),{reportRequired});
  }
  async function scan(event,fetcher=fetch,signal){
    const json=async path=>{const address='https://www.pdga.com'+path,controller=new AbortController(),cancel=()=>controller.abort(),timer=setTimeout(cancel,30000);signal?.addEventListener('abort',cancel,{once:true});if(signal?.aborted)cancel();try{const response=await fetcher(address,{credentials:'same-origin',cache:'no-store',signal:controller.signal});if(!response.ok)throw Error('Score data unavailable (HTTP '+response.status+').');if(response.url&&new URL(response.url).origin!=='https://www.pdga.com')throw Error('Score data redirected.');return await response.json();}finally{clearTimeout(timer);signal?.removeEventListener('abort',cancel);}};
    const overview=await json(`/api/v1/feat/tournament/${event}/overview`);if(String(overview?.tournId)!==String(event))throw Error('The API returned a different event.');
    if(!overview.liveRounds?.length)overview.liveRounds=await json(`/api/v1/live-tournaments/${event}/live-rounds`);
    if(!overview.liveLayouts?.length||overview.liveLayouts.some(l=>!l.liveLayoutDetails?.length))overview.liveLayouts=await json(`/api/v1/live-tournaments/${event}/live-layouts?include=LiveLayoutDetails`);
    const rounds=[...new Set(overview.liveRounds.map(r=>Number(r.round)))].filter(r=>r>0).sort((a,b)=>a-b),rows=[],issues=[],playerRounds=new Map();
    const listed=new Set((overview.divisions||[]).map(d=>d.division)),divisions=[...new Set(overview.liveRounds.map(r=>r.division))].filter(d=>!listed.size||listed.has(d)),summaries=new Map();let throttled=false;
    const summary=async division=>{if(summaries.has(division))return summaries.get(division);if(throttled)throw Error('Score checks paused after rate limiting; refresh in a minute.');try{const payload=await json(`/api/v1/feat/live-tournaments/${event}/event-division-results/${encodeURIComponent(division)}`);if(String(payload?.tournament?.tournId)!==String(event)||!Array.isArray(payload.results))throw Error('Unrecognized official round totals.');summaries.set(division,payload);return payload;}catch(error){if(/HTTP 429/.test(error.message))throttled=true;throw error;}};
    let results;try{results=await json(`/api/v1/live-tournaments/${event}/live-results?include=LiveScores.LiveHoleScores,LiveScores.LiveScorecard`);}catch(error){if(!/HTTP (?:500|422)\b/.test(error.message))throw error;issues.push('Event-wide scores were unavailable; reading each division and round instead.');}
    if(results&&!Array.isArray(results))throw Error('Unrecognized event score data.');
    if(!results)for(const division of divisions){try{await summary(division);}catch(error){issues.push(`${division}: ${error.message}`);if(throttled)break;}}
    for(const round of rounds){if(signal?.aborted)throw new DOMException('Stopped','AbortError');let model;
      let roundResults=results;
      if(globalThis.PDGATjing)try{
        const people=results||[...summaries.values()].flatMap(v=>v.results.map(e=>({...e.liveResult,liveScores:[]}))),active=[...new Set(overview.liveRounds.filter(r=>Number(r.round)===round&&people.some(p=>p.division===r.division)).map(r=>r.division))];
        const extra=await PDGATjing.supplement(event,round,active,overview,people);if(extra.used)roundResults=extra.results;
      }catch(error){issues.push(`Round ${round}: ${error.message}`);}
      if(roundResults){try{model=PDGACourseTracker.bulk(overview,roundResults,event,round).model;}catch(error){issues.push(`Round ${round}: ${error.message}`);continue;}}
      else{const pools=[];for(const division of divisions){
        if(throttled)break;
        const entries=summaries.get(division)?.results;
        // Round definitions can contain empty divisions and unused playoff rounds.
        if(!entries?.some(entry=>(entry.roundResults||[]).some(r=>Number(r.round)===round)))continue;
        try{const payload=await json(`/apps/tournament/live-api/live_results_fetch_round?TournID=${event}&Division=${encodeURIComponent(division)}&Round=${round}`),parts=Array.isArray(payload.data)?payload.data:[payload.data];if(parts.some(p=>!p||p.division!==division||!Array.isArray(p.scores)))throw Error('Unrecognized division scores.');
          for(const part of parts)for(const row of part.scores){const people=entries.map(e=>e.liveResult).filter(p=>p?.division===division),matches=people.filter(p=>String(p.resultId)===String(row.LiveResultID??row.ResultID)),named=people.filter(p=>same(p.firstName+' '+p.lastName,row.Name||[row.FirstName,row.LastName].join(' '))),person=matches.length===1?matches[0]:named.length===1?named[0]:null;if(person)row.LiveResultID=person.resultId;}
          pools.push(...parts);
        }catch(error){if(/HTTP 429/.test(error.message)){throttled=true;issues.push('Score checks paused after rate limiting; refresh in a minute.');}else issues.push(`Round ${round}, ${division}: ${error.message}`);}
      }model=PDGACourseTracker.model(pools);}
      for(const course of model.courses){rows.push(...detectCourse(course,round));for(const group of course.groups)for(const player of group.players){const key=String(player.resultId)+':'+round,previous=playerRounds.get(key);if(!previous||Object.keys(player.holeScores||{}).length>Object.keys(previous.player.holeScores||{}).length)playerRounds.set(key,{player,group,course});}}
      if(model.unplaced.length)issues.push(`Round ${round}: ${model.unplaced.length} player records lacked enough card/layout data for a DNF check.`);
    }
    // Public division summaries can omit coded rounds entirely, leaving only
    // dnf:true. Read TM only for those flagged players, once for all rounds.
    const known=new Map(),officialTotals=new Map(),dnfPlayers=new Map();let next=0;
    for(const person of results||[])if(person.dnf===true&&String(person.tournId)===String(event))dnfPlayers.set(String(person.resultId),{person,roundResults:[]});
    function collectKnown(person,result){
      const round=Number(result.round),division=person.division,key=String(person.resultId)+':'+round,context=playerRounds.get(key),player=context?.player||emptyLayoutPlayer(overview,result,person),orderedHoles=player?ordered(player,context?.group||{start:result.teeStart}):[],lastPlayed=orderedHoles.findLastIndex(h=>valid(player.holeScores[h.label])),suspect=context?warningFor(player,context.group,round):null;
      known.set(key,{key,resultID:String(person.resultId),name:clean(person.firstName+' '+person.lastName),division,round,layout:player?.layout||'',course:context?.course.name||overview.liveLayouts.find(l=>String(l.layoutId)===String(result.layoutId))?.courseName||'',start:context?.group.start||result.teeStart,currentCode:Number(result.score),restore:restoreValue(player),penalties:Number(player?.penalties)||0,reason:'Currently '+result.score,holes:orderedHoles.map((h,i)=>({label:h.label,par:h.par,length:h.length,units:h.units,score:valid(player.holeScores[h.label])?Number(player.holeScores[h.label]):null,flag:suspect?.holes[i]?.flag||(i>lastPlayed?'blank':'')}))});
    }
    await Promise.all(Array.from({length:Math.min(2,divisions.length)},async()=>{while(next<divisions.length){const division=divisions[next++];try{
      const payload=await summary(division);
      if(String(payload?.tournament?.tournId)!==String(event)||!Array.isArray(payload.results))throw Error('Unrecognized official round totals.');
      for(const entry of payload.results){const person=entry.liveResult;if(String(person?.tournId)!==String(event)||person.division!==division)throw Error('The division returned mismatched players.');if(person.dnf===true)dnfPlayers.set(String(person.resultId),{person,roundResults:entry.roundResults||[]});
        for(const result of entry.roundResults||[]){const round=Number(result.round);officialTotals.set(String(person.resultId)+':'+round,result.score);if(rounds.includes(round)&&code(result.score))collectKnown(person,result);}
      }
    }catch(error){issues.push(`${division}: existing DNF codes could not be checked (${error.message}).`);}}}));
    const targets=[...dnfPlayers.values()];next=0;
    await Promise.all(Array.from({length:Math.min(2,targets.length)},async()=>{while(next<targets.length){if(signal?.aborted)throw new DOMException('Stopped','AbortError');const {person,roundResults}=targets[next++],request={event,resultID:String(person.resultId),name:clean(person.firstName+' '+person.lastName),division:person.division,changes:[]},address=`https://www.pdga.com/apps/tournament/manager/${event}/player_round_edit?resultID=${request.resultID}`;
      try{const editor=playerEditor(await getPage(address,fetcher),address,request);for(const input of editor.inputs){const round=Number(input.name.match(/^roundScores\[Rd(\d+)\]$/)?.[1]);if(!round)continue;officialTotals.set(request.resultID+':'+round,input.value===''?null:Number(input.value));if(!code(input.value))continue;
        const assignments=overview.liveRounds.filter(r=>Number(r.round)===round&&r.division===person.division&&(!person.pool||String(r.pool||'')===String(person.pool))),layoutIds=[...new Set(assignments.map(r=>String(r.layoutId)))],assignment=layoutIds.length===1?assignments[0]:{};
        collectKnown(person,{...assignment,...roundResults.find(r=>Number(r.round)===round),round,score:Number(input.value)});
      }}catch(error){issues.push(`${request.name} (${person.division}) is flagged DNF, but TM round codes could not be read: ${error.message}`);}
    }}));
    const merged=new Map();for(const row of rows)if(!known.has(row.key)&&(!merged.has(row.key)||row.holes.filter(h=>valid(h.score)).length>merged.get(row.key).holes.filter(h=>valid(h.score)).length))merged.set(row.key,{...row,roundScore:officialTotals.get(row.key)});for(const row of known.values())merged.set(row.key,row);
    return {rows:[...merged.values()].sort((a,b)=>a.name.localeCompare(b.name)||a.round-b.round),issues:[...new Set(issues)],rounds,event};
  }
  function start(api,doc=document,address=location.href){
    const event=context(address);if(!event)return {stop(){}};
    let tab,panel,nav,active=false,stopped=false,busy=false,abort,cache,notice,table,save,refresh,originals={},originalTitle=null,dnfTitle=null,choices=new Map();const hidden=new Map(),navSelection=new Map(),backupKey='dnf-originals:'+event;
    const add=(tag,text,parent)=>{const n=doc.createElement(tag);if(text!==undefined)n.textContent=text;parent?.append(n);return n;};
    function showReportReminder(){
      if(panel.querySelector('[data-dnf-report-reminder]'))return;
      const reminder=add('p',undefined);reminder.dataset.dnfReportReminder='';reminder.setAttribute('role','alert');reminder.style.cssText='padding:10px 12px;border:1px solid #ad914b;border-radius:5px;background:#443919;color:#ffe5a0';add('strong','Important: ',reminder);reminder.append(doc.createTextNode('Please '));const link=add('a','re-submit the Event Report',reminder);link.href=`https://www.pdga.com/apps/tournament/manager/${event}/certification`;link.style.cssText='color:#bddfff;text-decoration:underline';reminder.append(doc.createTextNode(' to publish changes.'));panel.insertBefore(reminder,refresh);
    }
    function restore(){if(originalTitle!==null&&doc.title===dnfTitle)doc.title=originalTitle;originalTitle=dnfTitle=null;for(const [node,wasHidden]of hidden)node.hidden=wasHidden;hidden.clear();if(panel)panel.hidden=true;tab?.parentElement.classList.remove('current');tab?.removeAttribute('aria-current');for(const [item,state]of navSelection){item.classList.toggle('current',state.current);const link=item.querySelector('a');if(link){if(state.aria===null)link.removeAttribute('aria-current');else link.setAttribute('aria-current',state.aria);}}navSelection.clear();active=false;}
    const changed=c=>c.row.currentCode?c.checked?String(c.value)!==String(c.row.currentCode):c.restore!==null:c.checked;
    function totals(){if(save)save.disabled=busy||![...choices.values()].some(changed);}
    function render(){
      table.replaceChildren();choices.clear();const grouped=new Map();for(const row of cache?.rows||[]){if(!grouped.has(row.resultID))grouped.set(row.resultID,[]);grouped.get(row.resultID).push(row);}
      if(!grouped.size)add('p',cache?.issues.length?'No potential DNFs found in the available data. Some records could not be checked.':'No potential DNFs found.',table);
      for(const rows of grouped.values()){
        const card=add('section',undefined,table);card.className='dnf-card';add('h4',rows[0].name+' · '+rows[0].division,card);
        for(const row of rows){
          const block=add('div',undefined,card),label=add('label',undefined,block),check=add('input',undefined,label);check.type='checkbox';check.checked=!!row.currentCode;check.setAttribute('aria-label','DNF '+row.name+' round '+row.round);label.append(doc.createTextNode(` DNF · Round ${row.round} · ${row.course} · ${row.layout}`));const details=add(row.currentCode?'details':'div',undefined,block);details.dataset.dnfRoundDetails=row.key;if(row.currentCode){const summary=add('summary',row.currentCode===888?'888 Disciplinary recommendation — Details':'999 DNF — Details',details);summary.style.cssText='cursor:pointer;margin:5px 0;font-weight:600';}add('p',row.reason,details);holeChips(doc,details,row);
          const restoration=Object.hasOwn(originals,row.key)?originals[row.key]:row.restore??null,restoreNote=add('p','',details);if(row.currentCode)restoreNote.textContent=restoration===null?'Original total unavailable: not all hole scores are recorded. Review this round in TM.':'Uncheck DNF to restore '+(restoration===''?'the original blank score':restoration)+'.';
          const options=add('div',undefined,details);options.hidden=!check.checked;let selected=String(row.currentCode||999);const state={checked:check.checked,value:selected,restore:restoration,row};choices.set(row.key,state);
          for(const [value,text]of [['999','999 DNF'],['888','888 Disciplinary recommendation']]){const choice=add('label',undefined,options),radio=add('input',undefined,choice);radio.type='radio';radio.name='dnf-code-'+row.key;radio.value=value;radio.checked=value===selected;radio.onchange=()=>{selected=value;state.value=value;totals();};choice.append(doc.createTextNode(' '+text));}
          const help=add('a',' ?',options);help.href=rule;help.target='_blank';help.rel='noopener';help.title='Competition Manual 5.06';
          check.onchange=()=>{if(row.currentCode&&!check.checked&&restoration===null){check.checked=true;details.open=true;restoreNote.textContent='Cannot restore an unknown total. Review the hole scores in TM first.';return;}state.checked=check.checked;options.hidden=!check.checked;if(row.currentCode&&!check.checked)details.open=true;totals();};
        }
      }
      totals();
    }
    async function load(force=false){if(busy)return;busy=true;refresh.disabled=true;totals();notice.textContent='Reading event hole scores…';abort=new AbortController();try{if(force||!cache||Date.now()-cache.time>60000)cache={...await scan(event,fetch,abort.signal),time:Date.now()};if(stopped)return;originals=(await api.storage.local.get(backupKey))[backupKey]||{};render();notice.textContent=cache.issues.join(' ')||`Checked ${cache.rounds.length} round(s). Possible DNFs only; review the highlighted finishing holes.`;}catch(error){if(!stopped)notice.textContent=error.message;}finally{busy=false;if(refresh)refresh.disabled=false;totals();}}
    async function saveSelected(){if(busy)return;const selected=[...choices.values()].filter(changed),requests=new Map();if(!selected.length)return;for(const {row,value,checked,restore}of selected){if(!/^[1-9]\d*$/.test(row.resultID))throw Error('Missing player result ID.');if(!requests.has(row.resultID))requests.set(row.resultID,{event,resultID:row.resultID,name:row.name,division:row.division,changes:[]});requests.get(row.resultID).changes.push({round:row.round,value:checked?value:restore,...(row.currentCode?{originalCode:row.currentCode,restore:!checked}:{})});}
      busy=true;refresh.disabled=true;totals();const completed=[];try{notice.textContent='Checking the selected player score forms…';const prepared=[];for(const request of requests.values())prepared.push(await prepare(request));for(const item of prepared){for(const change of item.request.changes)if(!change.originalCode){const key=item.request.resultID+':'+change.round;originals[key]=JSON.parse(item.signature) .find(([name])=>name===('roundScores[Rd'+change.round+']'))[1];}await api.storage.local.set({[backupKey]:originals});notice.textContent='Saving '+item.request.name+'…';const result=await savePrepared(item);if(result.reportRequired)showReportReminder();completed.push(item.request.name);for(const c of choices.values())if(c.row.resultID===item.request.resultID)c.checked=false;}cache=null;notice.textContent='Saved: '+completed.join(', ')+'. Event report was not resubmitted. Refresh to check again.';table.replaceChildren();choices.clear();}catch(error){if(error.reportRequired)showReportReminder();notice.textContent=(completed.length?'Saved: '+completed.join(', ')+'. ':'')+error.message;for(const input of table.querySelectorAll('input'))input.disabled=true;choices.clear();cache=null;}finally{busy=false;refresh.disabled=false;totals();}}
    function open(){if(stopped)return;if(!active){originalTitle=doc.title;const eventName=clean(doc.querySelector('h1')?.textContent)||doc.title.split(' · ').slice(-2,-1)[0]||'Event '+event;dnfTitle='DNFs · '+eventName+' · PDGA Tournament Manager';doc.title=dnfTitle;}active=true;for(const sibling of [...nav.parentElement.children]){if(sibling===panel)continue;if(sibling.compareDocumentPosition(nav)&Node.DOCUMENT_POSITION_PRECEDING){if(!hidden.has(sibling))hidden.set(sibling,sibling.hidden);sibling.hidden=true;}}panel.hidden=false;for(const item of nav.children){if(item===tab.parentElement)continue;const link=item.querySelector('a');if(!navSelection.has(item))navSelection.set(item,{current:item.classList.contains('current'),aria:link?.getAttribute('aria-current')??null});item.classList.remove('current');link?.removeAttribute('aria-current');}tab.parentElement.classList.add('current');tab.setAttribute('aria-current','page');load();}
    function mount(){if(stopped||tab?.isConnected)return;const aces=[...doc.querySelectorAll('a[href]')].find(link=>{try{return new URL(link.getAttribute('href'),address).pathname===`/apps/tournament/manager/${event}/aces`;}catch{return false;}});if(!aces)return;nav=aces.closest('ul');if(!nav)return;const li=add('li',undefined,nav);tab=add('a','DNFs',li);tab.href='#pdga-dnfs';tab.dataset.dnfTab='';panel=add('section',undefined,nav.parentElement);panel.dataset.dnfReview='';panel.hidden=true;nav.after(panel);const style=add('style',undefined,panel);style.textContent='[data-dnf-review]{padding:12px 0;color:inherit;max-width:100%;min-width:0}[data-dnf-review] .dnf-card{width:fit-content;max-width:100%;box-sizing:border-box}[data-dnf-review] .dnf-score-scroll{max-width:100%;overflow-x:auto}[data-dnf-review] button{font:inherit;padding:7px 12px;margin:4px;border-radius:5px;cursor:pointer}[data-dnf-review] input{width:auto!important}[data-dnf-review] label{display:inline-block;margin:5px 12px 5px 0}[data-dnf-review] .dnf-card{padding:12px;margin:10px 0;border:1px solid #6b829a;border-radius:7px}[data-dnf-review] .dnf-card h4{margin:0 0 8px}[data-dnf-review] p{margin:6px 0}[data-dnf-review] [hidden]{display:none!important}';add('h3','Potential DNFs',panel);add('p','Review these suggestions before changing round totals. No event report will be resubmitted.',panel);refresh=add('button','Refresh',panel);refresh.type='button';refresh.onclick=()=>load(true);save=add('button','Save selected changes',panel);save.type='button';save.onclick=()=>saveSelected().catch(error=>{notice.textContent=error.message;});notice=add('p','',panel);notice.setAttribute('role','status');notice.setAttribute('aria-live','polite');table=add('div',undefined,panel);totals();tab.onclick=e=>{e.preventDefault();doc.defaultView.history.replaceState(null,'','#pdga-dnfs');open();};if(doc.defaultView.location.hash==='#pdga-dnfs')open();}
    function click(event){if(active&&nav?.contains(event.target)&&!tab?.contains(event.target))restore();}
    function hash(){if(doc.defaultView.location.hash==='#pdga-dnfs'){mount();if(tab)open();}else restore();}
    const observer=new MutationObserver(()=>{if(!tab?.isConnected)mount();});observer.observe(doc.body||doc.documentElement,{childList:true,subtree:true});doc.addEventListener('click',click,true);doc.defaultView.addEventListener('hashchange',hash);mount();
    return {open,stop(){stopped=true;abort?.abort();observer.disconnect();doc.removeEventListener('click',click,true);doc.defaultView.removeEventListener('hashchange',hash);restore();tab?.parentElement.remove();panel?.remove();}};
  }
  globalThis.PDGADnfReview=Object.freeze({rule,ordered,warningFor,detectCourse,statusFor,holeChips,restoreValue,reportPending,context,playerEditor,prepare,savePrepared,scan,start});
})();
