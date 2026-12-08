/* Read-only course traffic, using the same public feeds as PDGA Live. */
(() => {
  const timingVersion=17;
  const clean=v=>String(v??'').replace(/\s+/g,' ').trim();
  function divisionInterior(group){
    const codes=[...new Set((group.layoutGroupDivisions||group.players.filter(p=>!p.inactive).map(p=>p.division)).map(v=>clean(v).toUpperCase()).filter(Boolean))];
    if(!codes.length)return '?';if(codes.length===1)return codes[0];
    const parts=codes.map(code=>[code[0],code[1]==='J'?'A':code[1],code.slice(2)]);
    return [0,1,2].map(i=>parts.every(part=>part[i]===parts[0][i])?parts[0][i]:'*').join('');
  }
  function dotInterior(group,mode){
    if(mode==='size')return String(group.layoutGroupSize||group.players.filter(p=>!p.inactive).length);
    if(mode==='division')return divisionInterior(group);
    if(mode==='remaining'){
      const players=group.players.filter(p=>!p.inactive);
      return String(group.finished||group.pendingSubmission||!players.length?0:Math.min(...players.map(p=>Math.max(0,(p.holes?.length||0)-Math.max(0,Number(p.done)||0)))));
    }
    return '';
  }
  const dotFont=text=>Math.min(8,14/(Math.max(1,text.length)*.68));
  function remainingGroups(groups,kind){
    const active=groups.filter(g=>!g.waiting&&!g.finished&&!g.pendingSubmission&&!g.historyPositionUnknown);
    if(!active.length)return [];
    const values=active.map(g=>Number(dotInterior(g,'remaining'))),target=kind==='most-remaining'?Math.max(...values):Math.min(...values);
    return active.filter((g,i)=>values[i]===target);
  }
  function applyRecordedDnfs(model,entries,round){
    const codes=new Map();for(const entry of entries||[]){const id=String(entry.liveResult?.resultId??entry.resultId??'');const rows=(entry.roundResults||[]).filter(r=>Number(r.round)===Number(round));if(id&&rows.length===1&&[888,999].includes(Number(rows[0].score)))codes.set(id,Number(rows[0].score));}
    for(const course of model.courses)for(const group of course.groups)for(const player of group.players){const code=codes.get(String(player.resultId));if(code){player.roundTotal=code;player.recordedDnf=true;player.inactive=true;player.rosterInactive=true;}}
    return model;
  }
  function stackDivisionPill(placed,x,y,width,nx=0,ny=1){
    const collides=(px,py)=>placed.some(p=>Math.abs(px-p.x)<(width+p.width)/2+3&&Math.abs(py-p.y)<14);
    if(!collides(x,y)){const p={x,y,width};placed.push(p);return p;}
    for(let row=1;;row++)for(const direction of [-1,1]){const px=x+nx*row*7*direction,py=y+ny*row*7*direction;if(!collides(px,py)){const p={x:px,y:py,width};placed.push(p);return p;}}
  }
  function activeRound(overview,results,now=Date.now()){
    const rounds=new Map((overview.liveRounds||[]).map(r=>[String(r.roundId),r]));
    const layouts=new Map((overview.liveLayouts||[]).map(l=>[String(l.layoutId),l]));
    const day=time=>{try{return new Intl.DateTimeFormat('en-CA',{timeZone:overview.timeZone||'UTC',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(time));}catch{return '';}};
    const today=day(now),candidates=new Map();
    for(const player of Array.isArray(results)?results:[]){if(player.dnf)continue;
      for(const score of player.liveScores||[]){
        const r=rounds.get(String(score.roundId)),card=score.liveScorecard;
        if(!r||score.removedFromScorecard||card?.deletedAt||score.submittedAt||card?.submittedAt||card?.submitted||score.confirmed)continue;
        const count=new Set((score.liveHoleScores||[]).filter(h=>Number(h.score)>0).map(h=>h.holeOrdinal)).size,total=Number(layouts.get(String(r.layoutId))?.holes);
        if(total>0&&count>=total)continue;
        const time=Math.max(0,...[score.updateDate,card?.updatedAt,card?.createdAt,...(score.liveHoleScores||[]).map(h=>h.updateDate||h.createDate)].map(t=>Date.parse(t)).filter(Number.isFinite));
        if(!time||time>now||day(time)!==today||(!count&&!card?.createdAt))continue;
        candidates.set(String(r.round),Math.max(candidates.get(String(r.round))||0,time));
      }
    }
    return [...candidates].sort((a,b)=>b[1]-a[1]||Number(b[0])-Number(a[0]))[0]?.[0]||'';
  }
  function setDotText(node,text){
    node.textContent='';const svg=node.namespaceURI==='http://www.w3.org/2000/svg';
    for(const part of text.split(/(\*)/).filter(Boolean)){
      if(part!=='*'){node.append(document.createTextNode(part));continue;}
      const star=svg?document.createElementNS(node.namespaceURI,'tspan'):document.createElement('span');
      star.textContent='*';star.style.cssText='font-family:"Course Traffic Symbols",Consolas,monospace;font-size:150%;font-weight:700';
      if(svg){star.setAttribute('dominant-baseline','auto');star.setAttribute('alignment-baseline','baseline');star.setAttribute('baseline-shift','-.2em');star.setAttribute('textLength',String(parseFloat(getComputedStyle(node).fontSize)*.68));star.setAttribute('lengthAdjust','spacingAndGlyphs');}
      else star.style.cssText+=';display:inline-block;width:.453em;text-align:center;line-height:0;vertical-align:baseline;position:relative;top:.2em;letter-spacing:-.147em';
      node.append(star);
    }
  }
  function context(address){try{const u=new URL(address);return u.origin==='https://www.pdga.com'?u.pathname.match(/^\/(?:live\/event|tour\/event|apps\/tournament\/(?:manager|central)|apps\/admin\/(?:tournament|ratings\/event|live-scoring\/event))\/([1-9]\d*)(?:\/|$)/)?.[1]||'':'';}catch{return '';}}
  const color=(count,scheme=false)=>scheme==='pdga'?(count>=4?'#cfde20':count===3?'#009f95':'#003462'):(scheme===true||scheme==='accessible')?(count>=4?'#8e44ad':count===3?'#e69f00':'#0072b2'):(count>=4?'#d53c32':count===3?'#e9b627':'#318655');
  function throwProgress(records,hole){
    const usable=(records||[]).filter(t=>Number(t.holeOrdinal)===hole.ordinal&&Number(t.throwOrdinal)>0&&Number(t.zoneId)!==8).sort((a,b)=>Number(b.throwOrdinal)-Number(a.throwOrdinal)||Number(b.throwId)-Number(a.throwId));
    const latest=usable[0];if(!latest)return null;
    const zones={1:['Fairway',.4],2:['Off fairway',.4],3:['Circle 1',.88],4:['Circle 2',.75],5:['Basket',.97],6:['Out of bounds',.3],7:['Hazard',.3],9:['Tee',.04],10:['Drop zone',.25],11:['Missed mando',.3],12:['Lost disc',.3]},zone=zones[Number(latest.zoneId)]||['Throw recorded',Math.min(.65,.12+.13*(Number(latest.throwOrdinal)-1))];
    let fraction=zone[1];const distance=Number(latest.distanceToTarget);
    if(latest.distanceToTarget!==null&&latest.distanceToTarget!==undefined&&Number.isFinite(distance)&&distance>=0&&hole.length>0&&[1,2,3,4].includes(Number(latest.zoneId)))fraction=Math.max(.12,Math.min(.94,1-distance/hole.length));
    return {fraction,zone:zone[0],throwNumber:Number(latest.throwOrdinal)};
  }
  function groupThrowProgress(group){const players=group.players.filter(p=>!p.finished&&!p.inactive&&p.hole===group.hole),tracked=players.map(p=>p.throwProgress).filter(Boolean);if(!tracked.length)return null;const progress=tracked.reduce((a,b)=>a.fraction<=b.fraction?a:b);return {...progress,trackedPlayers:tracked.length,totalPlayers:group.players.filter(p=>!p.inactive).length};}
  function holeFinishedAt(group,label){const players=group.players.filter(p=>!p.inactive);const times=players.map(p=>p.holeFinishes?.[label]);return times.length&&times.every(Number.isFinite)?Math.max(...times):null;}
  function positionUpdated(group,event={}){return Math.max(wallClockEpoch(group.calculationStart??group.actualStart,event.TimeZone)||0,...group.players.filter(p=>!p.inactive).map(p=>Number(p.lastScoreAt)||0));}
  function bulkEnteredTimes(entries){const times=Object.values(entries||{}).filter(Number.isFinite),counts=new Map();for(const t of times){const key=Math.floor(t/1000);counts.set(key,(counts.get(key)||0)+1);}const batched=[...counts.values()].filter(n=>n>=4).reduce((a,b)=>a+b,0);return times.length>=6&&batched>=times.length*.8&&times.length-batched<3;}
  function csvNumber(value){const s=clean(value);if(/^(?:<\s*1|less than (?:1|one)|under (?:1|one))\s*(?:card[- ]minutes?|minutes?|mins?)$/i.test(s))return 0;if(!s||/^(?:—|Unavailable|Not started|Not assigned)$/i.test(s))return '';if(s==='E')return 0;const clock=s.match(/^(\d+):(\d{2})$/);if(clock)return Number(clock[1])*60+Number(clock[2]);const number=s.replace(/\s*(?:card-minutes|minutes|min|ft)\s*$/i,'').replace(/^\+/,'');return /^-?\d+(?:\.\d+)?$/.test(number)?Number(number):s;}
  function timingSearch(panel,state){
    const doc=panel.ownerDocument,label=doc.createElement('label'),input=doc.createElement('input'),note=doc.createElement('small');
    label.textContent='Player search';label.style.cssText='display:block;margin:10px 0;font-size:12px';input.type='search';input.placeholder='Player search';input.setAttribute('aria-label','Player search within timing details');input.dataset.timingSearch='';input.value=state.playerQuery||'';input.setAttribute('value',input.value);input.style.cssText='display:block;box-sizing:border-box;width:100%;margin-top:4px;padding:7px 9px;border:1px solid var(--al,#637991);border-radius:6px;background:var(--as,#223349);color:var(--ai,#e5edf7);font:inherit';label.append(input);note.dataset.timingSearchEmpty='';note.textContent='No matching players.';note.hidden=true;panel.querySelector('.tip-heading')?.after(label);label.after(note);
    const filter=()=>{const box=input.closest('.tip')||panel,query=input.value.trim().toLocaleLowerCase(),rows=[...box.querySelectorAll('[data-group-key].tip-player')];for(const table of box.querySelectorAll('table')){const index=[...table.querySelectorAll('thead th')].findIndex(th=>/^Players(?:\s|$)/i.test(th.textContent.trim()));if(index>=0)for(const row of table.querySelectorAll('tbody tr')){row.dataset.playerSearchText=row.cells[index]?.textContent||'';rows.push(row);}}for(const row of rows){row.dataset.searchDisplay??=row.style.display;row.hidden=!!query&&!(row.dataset.playerSearchText||row.textContent).toLocaleLowerCase().includes(query);if(row.hidden)row.style.setProperty('display','none','important');else if(row.dataset.searchDisplay)row.style.display=row.dataset.searchDisplay;else row.style.removeProperty('display');}note.hidden=!query||rows.some(row=>!row.hidden);};
    input.oninput=()=>{state.playerQuery=input.value;input.setAttribute('value',input.value);filter();};filter();return input;
  }
  function timingSections(panel,state){
    state.collapsedSections??={};
    for(const heading of [...panel.querySelectorAll('h4')]){
      const scroll=heading.nextElementSibling;if(!scroll?.classList.contains('analysis-scroll'))continue;
      const key=heading.textContent,section=panel.ownerDocument.createElement('details'),summary=panel.ownerDocument.createElement('summary');section.dataset.timingSection=key;section.open=state.collapsedSections[key]!==true;section.style.cssText='margin:10px 0;border:1px solid var(--al,#526780);border-radius:7px;padding:8px';summary.style.cssText='cursor:pointer;font-weight:700';heading.style.cssText='display:inline;margin:0;font:inherit';heading.before(section);summary.append(heading);section.append(summary,scroll);section.ontoggle=()=>{state.collapsedSections[key]=!section.open;};
    }
    const holeTable=panel.querySelector('[data-hole-analysis-table]'),search=panel.querySelector('[data-timing-search]');if(holeTable&&search){const section=holeTable.closest('details'),label=search.parentElement,note=panel.querySelector('[data-timing-search-empty]');const cardSize=panel.querySelector('[data-card-size-table]')?.closest('details');if(cardSize)section.after(cardSize);(cardSize||section).after(label);if(note)label.after(note);}
  }
  function infoCsv(panel,metadata=[]){
    const text=node=>{const copy=node.cloneNode(true);for(const control of copy.querySelectorAll('[data-info-csv],[data-info-popout],[data-waiting-help],[data-waiting-explanation]'))control.remove();return clean(copy.textContent).replace(/ [▾▴]$/,'');},rows=[...metadata];
    const heading=panel.querySelector('.tip-heading');if(heading)rows.push(['Panel',text(heading)]);
    const records=[...panel.querySelectorAll('[data-csv-record]:not([hidden])')].map(node=>JSON.parse(node.dataset.csvRecord));
    const writeRecords=()=>{const headers=panel.dataset.csvHeaders?JSON.parse(panel.dataset.csvHeaders):[...new Set(records.flatMap(row=>Object.keys(row)))];rows.push(headers);for(const record of records)rows.push(headers.map(key=>record[key]??''));};
    if(panel.querySelector('table')){for(const table of panel.querySelectorAll('table')){const section=table.parentElement.previousElementSibling;rows.push([]);if(section?.tagName==='H4'||section?.tagName==='SUMMARY')rows.push([text(section)]);const headers=[...table.querySelectorAll('thead th')].map(text),groupPrefix=text(table.querySelector('tbody tr td')||table).match(/^(Starting hole|Tee time) /)?.[1],exportHeaders=headers.map(h=>h==='Group'&&groupPrefix?groupPrefix:/^(Avg play|Avg wait|Elapsed|Playing|Waiting|Total wait)$/.test(h)?h+' (min)':/^(?:Wait caused|Total wait caused|Avg wait caused)$/.test(h)?h+' (card-minutes)':h==='Distance'?'Distance (ft)':h);rows.push(exportHeaders);for(const row of table.querySelectorAll('tbody tr:not([hidden])'))rows.push([...row.children].map((cell,i)=>{const value=text(cell);return /^(Avg play|Avg wait|Elapsed|Playing|Waiting|Total wait|Total wait caused|Avg wait caused|Wait caused|Distance|Avg score|Par|Cards)$/.test(headers[i])?csvNumber(value):value.replace(/^(?:Group · |Starting hole |Tee time )/,'');}));}}
    else{for(const note of panel.querySelectorAll('.tip-layout,.tip-note,[data-stale-warning]'))rows.push(['Note',text(note)]);const metrics=[...panel.querySelectorAll('.tip-metric')];if(metrics.length){rows.push(metrics.map(row=>{const label=text(row.firstElementChild).replace(/:$/,'');return label==='Wait caused'?label+' (card-minutes)':/^(Elapsed time|Time on this hole|Time waiting on tee|Time waiting)$/.test(label)?label+' (min)':label;}));rows.push(metrics.map(row=>{const label=text(row.firstElementChild);return /^(Elapsed time|Wait caused|Time on this hole|Time waiting)/.test(label)?csvNumber(text(row.lastElementChild)):text(row.lastElementChild);}));}if(records.length||panel.dataset.csvHeaders){rows.push([]);writeRecords();}}
    return rows.map(row=>row.map(value=>{let v=String(value??'');if(/^[=+@-]/.test(v)&&!/^[-+]?\d+(?:\.\d+)?$/.test(v))v="'"+v;return '"'+v.replace(/"/g,'""')+'"';}).join(',')).join('\r\n');
  }
  function statusCsvRecord(g,course,event,round,now,kind,caused){
    const pending=kind==='pending'?pendingCardTiming(g,event):null,start=pending?pending.start:g.calculationStart??g.actualStart,end=pending?pending.end:g.calculationEnd,clock=t=>!Number.isFinite(t)?'':pending?new Intl.DateTimeFormat('en-GB',{timeZone:event.TimeZone||'UTC',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(t)):new Date(t).toISOString().slice(11,16);
    return {Division:[...new Set(g.players.map(p=>p.division))].join(', '),Players:g.players.map(p=>p.name).join(', '),'Group size':g.players.length,...(course.shotgun?{'Starting hole':g.start}:{'Tee time':g.tee||''}),...(kind==='finished'||kind==='pending'||kind==='on-course'?{'Start Time':clock(start)||g.tee||'',...(kind==='on-course'?{'Current hole':g.hole||''}:{'End Time':clock(end)}),'Elapsed Time (min)':pending?pending.minutes??'':csvNumber(groupElapsed(g,event,round,now))}:{}),...(kind==='waiting-rank'?{'Wait caused (card-minutes)':Number.isFinite(caused)?caused:''}:{})};
  }
  function smallGroup(group){const count=group.layoutGroupSize??(group.rosterConfirmed?group.players.length:group.players.filter(p=>!p.inactive).length);return count>0&&count<=2?count:0;}
  function liveKeeperStatus(group,cards,complete=false){
    const active=group.players.filter(p=>!p.inactive),done=Math.max(0,...active.map(p=>p.done||0)),names=new Set(group.players.map(p=>nameKey(p.name)));
    // TM can expose a fuller roster than the API. Extra confirmed cardmates
    // must not invalidate the keeper cards for the players we already know.
    const matching=cards.filter(c=>{const shared=c.players?.filter(name=>names.has(nameKey(name))).length||0;return shared>=Math.min(2,names.size)&&shared>=Math.ceil(names.size/2);});
    return new Map(group.players.map(p=>{const own=matching.filter(c=>nameKey(c.author)===nameKey(p.name)),progress=Math.max(-1,...own.map(c=>Number.isInteger(c.recordedHoles)?c.recordedHoles:-1));return [nameKey(p.name),own.length?{symbol:progress>=done&&progress>0?'✓':'?',text:progress<0?'Scorekeeping progress unavailable in Tournament Manager.':progress>=done&&progress>0?`Keeping score: ${progress} holes recorded on their TM scorecard.`:`Scorekeeper card exists but is behind the group: ${progress} holes recorded; group has completed ${done}.`}:complete&&matching.length?{symbol:'X',text:'No scorecard owned by this player was found on the current Tournament Manager scorecards page.'}:null];}));
  }
  function fillKeeperUnknowns(group){
    if(!group.players.some(p=>p.keeperStatus))return;
    for(const p of group.players)if(!p.keeperStatus)p.keeperStatus={symbol:'?',text:'Scorekeeper information is available for this group, but this player’s scorekeeper card has not been verified yet.'};
  }
  function keeperIndicator(row,status){
    if(!status)return;
    const badge=row.ownerDocument.createElement('small');badge.dataset.scorekeeperStatus=status.symbol;badge.textContent=status.symbol;badge.title=status.text;badge.setAttribute('aria-label',status.text);badge.tabIndex=0;badge.style.cssText='flex:none;min-width:18px;text-align:center;font-weight:700;cursor:help;pointer-events:auto;color:'+(status.symbol==='✓'?'#a7e6bd':status.symbol==='X'?'#ffc0b8':'#f5d48b');const name=row.querySelector('span');if(name){name.style.flex='0 1 auto';name.style.minWidth='0';name.after(badge);}else row.append(badge);
    let tip;
    const hide=()=>{tip?.remove();tip=null;};
    const show=()=>{
      if(tip?.isConnected)return;
      tip=row.ownerDocument.createElement('div');tip.dataset.scorekeeperExplanation='';tip.setAttribute('role','tooltip');tip.textContent=status.text;
      tip.style.cssText='position:fixed;inset:auto;margin:0;box-sizing:border-box;max-width:min(300px,calc(100vw - 16px));width:max-content;white-space:normal;padding:7px 9px;border:1px solid #849bb7;border-radius:5px;background:#172d49;color:#fff;font:13px/1.45 "Source Sans 3",sans-serif;box-shadow:0 3px 12px #0005;pointer-events:none;z-index:2147483647';
      tip.setAttribute('popover','manual');badge.append(tip);try{tip.showPopover?.();}catch{}
      const rect=badge.getBoundingClientRect(),view=row.ownerDocument.defaultView,bounds=tip.getBoundingClientRect();tip.style.left=Math.max(8,Math.min(rect.right-bounds.width,view.innerWidth-bounds.width-8))+'px';tip.style.top=Math.max(8,rect.top-bounds.height-6>=8?rect.top-bounds.height-6:Math.min(rect.bottom+6,view.innerHeight-bounds.height-8))+'px';
    };
    badge.onpointerenter=badge.onpointermove=badge.onfocus=show;badge.onpointerleave=badge.onblur=hide;badge.onkeydown=e=>{if(e.key==='Escape')hide();};
  }  function matchingCardTimes(a,b,simultaneous=false){
    const shared=[...a].filter(([hole])=>b.has(hole));if(shared.length<4)return false;
    const close=shared.filter(([hole,t])=>Math.abs(t-b.get(hole))<=(simultaneous?120000:90000)),differences=close.map(([hole,t])=>Math.abs(t-b.get(hole))).sort((x,y)=>x-y),span=close.map(([,t])=>t);
    return close.length>=(simultaneous?8:4)&&close.length/shared.length>=.8&&differences[Math.floor(differences.length/2)]<=(simultaneous?60000:20000)&&Math.max(...span)-Math.min(...span)>=15*60000;
  }
  // Independent keepers can enter an occasional hole several minutes late.
  // Use this only for tiny fragments sharing a tee slot and card-opening time.
  function matchingDelayedEntries(a,b){
    const shared=[...a].filter(([hole])=>b.has(hole)),close=shared.filter(([hole,t])=>Math.abs(t-b.get(hole))<=60000),differences=close.map(([hole,t])=>Math.abs(t-b.get(hole))).sort((x,y)=>x-y),times=close.map(([,t])=>t);
    return shared.length>=8&&close.length>=8&&close.length/shared.length>=.6&&differences[Math.floor(differences.length/2)]<=30000&&Math.max(...times)-Math.min(...times)>=45*60000;
  }
  function mostAdvancedGroup(group){if(group.historyPositionUnknown)return {...group,hole:null,waiting:false,throwProgress:null};const players=group.players.filter(p=>!p.inactive),leader=[...players].sort((a,b)=>b.done-a.done)[0],submissionKnown=players.some(p=>typeof p.submitted==='boolean'),pendingSubmission=submissionKnown&&!players.some(p=>p.submitted)&&players.some(p=>p.holes?.length&&p.done>=p.holes.length),finished=!pendingSubmission&&group.finished,first=Math.max(0,leader?.holes?.findIndex(h=>h.label===group.start)??0),hole=finished||pendingSubmission?null:leader?.holes?.length&&leader.done>=leader.holes.length?leader.holes[(first+leader.holes.length-1)%leader.holes.length].label:leader?.hole??group.hole;return {...group,finished,pendingSubmission,hole,disagreement:new Set(players.map(p=>p.hole)).size>1,throwProgress:hole===group.hole?group.throwProgress:null};}
  function scoringStale(group,now=Date.now(),event={}){const last=positionUpdated(group,event);return !group.finished&&!group.waiting&&last>0&&activeDuration(last,now,event.delays)>=15*60000;}
  function pendingCardTiming(group,event){const start=wallClockEpoch(group.calculationStart??group.actualStart,event.TimeZone),ends=group.players.filter(p=>!p.inactive&&p.holes?.length&&p.done>=p.holes.length).map(p=>{const first=Math.max(0,p.holes.findIndex(h=>h.label===group.start));return p.holeFinishes?.[p.holes[(first+p.holes.length-1)%p.holes.length].label];}).filter(Number.isFinite),end=ends.length?Math.min(...ends):null;return {start,end:Number.isFinite(start)&&end<start?null:end,minutes:Number.isFinite(start)&&Number.isFinite(end)&&end>=start?(end-start)/60000:null};}
  function positionArrived(group,event={}){const players=group.players.filter(p=>!p.inactive),done=Math.max(0,...players.map(p=>p.done||0)),times=players.filter(p=>p.done===done).map(p=>{const fallback=p.progressAt??Math.max(0,...Object.values(p.holeFinishes||{})),index=p.holes?.findIndex(h=>h.label===group.hole);return index>=0?p.holeFinishes?.[p.holes[(index+p.holes.length-1)%p.holes.length].label]??fallback:fallback;}).filter(t=>Number.isFinite(t)&&t>0);return times.length?Math.min(...times):Math.max(wallClockEpoch(group.calculationStart??group.actualStart,event.TimeZone)||0,...players.map(p=>Number(p.progressAt)||0));}
  function estimatedPositions(course,now=Date.now(),event={}){
    // A replacement keeper card can report its creation time as the tee time.
    // Scoring before that time disproves its use as a scheduled order anchor.
    const reliableTee=g=>{const first=Math.min(...g.players.filter(p=>!p.inactive).flatMap(p=>Object.values(p.holeFinishes||{})).filter(t=>Number.isFinite(t)&&t>0));if(!Number.isFinite(first)||!event.TimeZone||!/^\d{2}:\d{2}/u.test(g.tee||''))return true;try{const parts=Object.fromEntries(new Intl.DateTimeFormat('en-US',{timeZone:event.TimeZone,hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(new Date(first)).map(p=>[p.type,p.value]));return Number(g.tee.slice(0,2))*60+Number(g.tee.slice(3,5))<=Number(parts.hour)*60+Number(parts.minute)+5;}catch{return true;}};
    course={...course,groups:course.groups.map(mostAdvancedGroup)};if(pauseAt(course,now))return course;const active=course.groups.filter(g=>!g.finished&&!g.waiting&&!g.pendingSubmission&&!g.historyPositionUnknown),updated=g=>positionArrived(g,event);
    const displayed=course.groups.map(g=>{
      const last=updated(g),index=course.holes.findIndex(h=>h.label===g.hole);
      if(course.shotgun||event.CurrentProgressOnly||!active.includes(g)||g.throwProgress||!last||activeDuration(last,now,course.delays)<15*60000||index<0||g.players.some(p=>!p.inactive&&p.done>=p.holes.length-1))return g;
      const progress=card=>Math.max(...card.players.filter(p=>!p.inactive).map(p=>p.done||0)),ownProgress=progress(g),previous=course.holes[(index+course.holes.length-1)%course.holes.length].label;
      const caught=course.groups.filter(other=>{
        if(other===g||other.waiting||!reliableTee(other)||updated(other)<=last+10*60000||updated(other)>now)return false;
        if(course.shotgun){if(other.start!==g.start)return other.hole===g.hole;}
        else if(other.start!==g.start||!g.tee||!other.tee||other.tee<=g.tee)return false;
        const arrival=ownProgress===0?wallClockEpoch(other.calculationStart??other.actualStart,event.TimeZone)??holeFinishedAt(other,g.hole):holeFinishedAt(other,previous);
        return progress(other)>=ownProgress&&Number.isFinite(arrival)&&arrival>=last+10*60000&&arrival<=now;
      });
      if(!caught.length)return g;
      const remaining=Math.min(...g.players.filter(p=>!p.inactive).map(p=>p.holes.length-1-p.done)),advance=Math.min(remaining,Math.max(...caught.map(other=>course.shotgun&&other.start!==g.start?1:progress(other)-ownProgress+1)));
      if(advance<1)return g;
      return {...g,hole:course.holes[(index+advance)%course.holes.length].label,positionProgress:ownProgress+advance,estimatedPosition:true,recordedHole:g.hole,throwProgress:null};
    });
    if(!course.shotgun){
      const ordered=displayed.filter(g=>!g.finished&&!g.waiting&&!g.pendingSubmission&&!g.historyPositionUnknown&&g.tee&&reliableTee(g)&&g.hole&&positionArrived(g,event)>0&&positionArrived(g,event)<=now).sort((a,b)=>b.tee.localeCompare(a.tee));
      const distance=g=>{const first=course.holes.findIndex(h=>h.label===g.start),current=course.holes.findIndex(h=>h.label===g.hole);return first<0||current<0?-1:(current-first+course.holes.length)%course.holes.length;};
      for(let i=0;i<ordered.length;i++){const following=ordered[i];for(let j=i+1;j<ordered.length;j++){const earlier=ordered[j];if(earlier.tee>=following.tee||earlier.start!==following.start||earlier.throwProgress||distance(earlier)<0||distance(following)<=distance(earlier))continue;
          earlier.recordedHole=earlier.recordedHole||earlier.hole;earlier.hole=following.hole;earlier.positionProgress=following.positionProgress??Math.max(...following.players.filter(p=>!p.inactive).map(p=>p.done||0));earlier.estimatedPosition=true;earlier.estimateReason='A later tee-time card has recorded farther progress; preserving card order.';earlier.throwProgress=null;
        }}
    }
    if(course.shotgun){
      const count=course.holes.length,index=label=>course.holes.findIndex(h=>h.label===label),distance=g=>(index(g.hole)-index(g.start)+count)%count;
      const waves=new Map();for(const g of displayed){if(g.finished||g.waiting||g.pendingSubmission||!g.tee||index(g.start)<0||index(g.hole)<0)continue;if(!waves.has(g.tee))waves.set(g.tee,[]);waves.get(g.tee).push(g);}
      for(const wave of waves.values()){
        // A later score entry is not permission for a card to pass the card
        // originally ahead of it. Infer only forward positions, never a lap.
        for(let pass=0;pass<wave.length;pass++){let changed=false;for(const behind of wave){if(positionArrived(behind,event)>now)continue;const ahead=wave.filter(g=>g!==behind&&index(g.start)!==index(behind.start)).sort((a,b)=>(index(a.start)-index(behind.start)+count)%count-(index(b.start)-index(behind.start)+count)%count)[0];if(!ahead||ahead.throwProgress)continue;const gap=(index(ahead.start)-index(behind.start)+count)%count;if(distance(behind)<=distance(ahead)+gap)continue;
            ahead.recordedHole=ahead.recordedHole||ahead.hole;ahead.hole=behind.hole;ahead.positionProgress=distance(ahead);ahead.estimatedPosition=true;ahead.estimateReason='A following shotgun card has recorded farther progress; preserving starting-hole order.';ahead.throwProgress=null;changed=true;
          }if(!changed)break;}
        for(const g of wave)g.shotgunQueueRank=distance(g);
      }
    }
    return {...course,groups:displayed};
  }
  function wallClockEpoch(value,zone){if(!Number.isFinite(value)||!zone)return null;try{const fmt=new Intl.DateTimeFormat('en-US',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});let actual=value;for(let i=0;i<4;i++){const p=Object.fromEntries(fmt.formatToParts(new Date(actual)).map(p=>[p.type,p.value]));actual+=value-Date.UTC(+p.year,+p.month-1,+p.day,+p.hour,+p.minute,+p.second);}return actual;}catch{return null;}}
  // A scoring silence is evidence of a pause, not proof of its cause. Work by
  // course and use original entries once per group/hole, never correction times.
  const delayCache=new WeakMap();
  function detectDelays(course,now=Date.now()){
    const cached=delayCache.get(course),minute=Math.floor(now/60000);if(cached?.minute===minute)return cached.delays;
    const series=course.groups.map(g=>{const holes=new Map();for(const p of g.players.filter(p=>!p.inactive&&!p.historyTimingUnavailable))for(const [hole,t]of Object.entries(p.holeFinishes||{}))if(Number.isFinite(t)&&t>0)holes.set(hole,Math.min(holes.get(hole)??Infinity,t));const times=[...holes.values()].sort((a,b)=>a-b),ongoing=!g.finished&&!g.waiting&&!g.pendingSubmission&&!g.historyPositionUnknown&&Math.max(0,...g.players.map(p=>p.done||0))<course.holes.length&&times.at(-1)>now-12*3600000;return {key:g.key,labels:new Map([...holes].map(([label,t])=>[t,label])),times,first:times[0],last:ongoing?now:times.at(-1),ongoing};}).filter(s=>s.times.length);
    const normal=series.flatMap(s=>s.times.slice(1).map((t,i)=>(t-s.times[i])/60000)).filter(m=>m>=2&&m<=25).sort((a,b)=>a-b),cadence=normal.length?normal[Math.floor(normal.length/2)]:10,margin=Math.min(10,Math.max(3,cadence/2))*60000;
    const gaps=series.flatMap(s=>{const times=s.ongoing?[...s.times,now]:s.times;return times.slice(1).map((t,i)=>({key:s.key,hole:s.labels.get(times[i]),start:times[i]+margin,end:s.ongoing&&i===times.length-2?t:t-margin})).filter(g=>g.end-g.start>=30*60000);});
    if(gaps.length<4){delayCache.set(course,{minute,delays:[]});return [];}const marks=[...new Set([...gaps.flatMap(g=>[g.start,g.end]),...series.flatMap(s=>[s.first,s.last])])].sort((a,b)=>a-b),delays=[];
    for(let i=1;i<marks.length;i++){const start=marks[i-1],end=marks[i],active=series.filter(s=>s.first<=start&&s.last>=end),quiet=new Set(gaps.filter(g=>g.start<=start&&g.end>=end).map(g=>g.key));if(active.length<4||quiet.size<Math.max(4,Math.ceil(active.length*.8))||new Set(gaps.filter(g=>g.start<=start&&g.end>=end).map(g=>g.hole)).size<Math.min(3,course.holes.length))continue;const previous=delays.at(-1);if(previous?.end===start){previous.end=end;previous.groups=Math.min(previous.groups,quiet.size);}else delays.push({start,end,groups:quiet.size,eligible:active.length,estimated:true});}
    const result=delays.filter(d=>d.end-d.start>=30*60000).map(d=>({...d,ongoing:d.end===now}));delayCache.set(course,{minute,delays:result});return result;
  }
  function activeDuration(start,end,delays=[]){if(!Number.isFinite(start)||!Number.isFinite(end)||end<=start)return 0;const overlaps=delays.map(d=>[Math.max(start,d.start),Math.min(end,d.ongoing?Infinity:d.end)]).filter(([a,b])=>b>a).sort((a,b)=>a[0]-b[0]);let paused=0,last=start;for(const [a,b]of overlaps){paused+=Math.max(0,b-Math.max(last,a));last=Math.max(last,b);}return Math.max(0,end-start-paused);}
  function pauseAt(course,now){return (course.delays||[]).find(d=>d.start<=now&&(d.ongoing||d.end>=now));}
  function historyCuts(courses,event,bounds,now=Date.now()){
    const rows=courses.map(c=>({delays:detectDelays(c,now),unknown:c.groups.some(g=>!g.finished&&!g.waiting&&!g.pendingSubmission&&!g.historyPositionUnknown&&!g.players.some(p=>Object.values(p.holeFinishes||{}).some(Number.isFinite))),playing:c.groups.map(g=>{const times=g.players.flatMap(p=>Object.values(p.holeFinishes||{})).filter(Number.isFinite);if(!times.length)return null;const start=wallClockEpoch(g.calculationStart??g.actualStart,event.TimeZone)??Math.min(...times),end=g.finished||g.pendingSubmission?Math.max(...times):now;return {start,end};}).filter(Boolean)})),candidates=rows.flatMap(c=>c.delays).filter(d=>d.end-d.start>=45*60000),marks=[...new Set([bounds.start,bounds.end,...candidates.flatMap(d=>[d.start,d.end]),...rows.flatMap(c=>c.playing.flatMap(p=>[p.start,p.end]))])].filter(t=>t>=bounds.start&&t<=bounds.end).sort((a,b)=>a-b),cuts=[];
    for(let i=1;i<marks.length;i++){const start=marks[i-1],end=marks[i];if(!candidates.some(d=>d.start<=start&&d.end>=end)||!rows.every(c=>!c.unknown&&(c.delays.some(d=>d.start<=start&&d.end>=end)||!c.playing.some(p=>p.start<end&&p.end>start))))continue;const previous=cuts.at(-1);if(previous?.end===start)previous.end=end;else cuts.push({start,end});}return cuts.filter(d=>d.end-d.start>=45*60000);
  }
  function historyAxis(bounds,cuts=[]){
    const spans=cuts.map(d=>({start:Math.max(bounds.start,d.start),end:Math.min(bounds.end,d.end)})).filter(d=>d.end>d.start).sort((a,b)=>a.start-b.start),merged=[];for(const d of spans){const last=merged.at(-1);if(last&&d.start<=last.end)last.end=Math.max(last.end,d.end);else merged.push({...d});}
    const toOffset=time=>{time=Math.max(bounds.start,Math.min(bounds.end,time));return time-merged.reduce((sum,d)=>sum+Math.max(0,Math.min(time,d.end)-d.start),0);},max=toOffset(bounds.end),toTime=value=>{let time=Math.max(bounds.start,Math.min(max,value));for(const d of merged){if(time<d.start)break;time+=d.end-d.start;}return Math.min(bounds.end,time);};return {...bounds,cuts:merged,max,toOffset,toTime};
  }
  function timeOnHole(group,course,event,now=Date.now(),playing=true){const raw=rawTimeOnHole(group,course,event,now,playing);if(!Number.isFinite(raw.minutes))return raw;const minutes=activeDuration(now-raw.minutes*60000,now,course.delays)/60000,paused=!!pauseAt(course,now);return {...raw,minutes,paused,text:(raw.text.startsWith('At least ')?'At least ':'')+(minutes<1&&raw.text==='Less than 1 min'?'Less than 1 min':Math.floor(minutes)+' min')+(paused?' · paused':raw.text.endsWith('(observed)')?' (observed)':'')};}
  function rawTimeOnHole(group,course,event,now=Date.now(),playing=true){
    if(group.pendingSubmission)return {minutes:null,text:'Awaiting scorecard submission'};
    if(!playing&&!group.finished&&!group.waiting){
      const index=course.holes.findIndex(h=>h.label===group.hole),previous=index<0?null:course.holes[(index+course.holes.length-1)%course.holes.length].label;
      if(group.estimatedPosition&&group.recordedHole!==group.hole)return {minutes:null,text:'Unavailable (estimated position)'};
      const players=group.players.filter(p=>!p.inactive),done=Math.max(0,...players.map(p=>p.done||0)),entries=players.filter(p=>p.done===done).map(p=>p.holeFinishes?.[previous]).filter(t=>Number.isFinite(t)&&t<=now);
      const arrived=entries.length?Math.min(...entries):done===0?wallClockEpoch(group.calculationStart??group.actualStart,event.TimeZone):null,minutes=Number.isFinite(arrived)&&arrived<=now?(now-arrived)/60000:null;
      return {minutes,text:Number.isFinite(minutes)?minutes<1?'Less than 1 min':Math.floor(minutes)+' min':'Unavailable'};
    }
    if(group.estimatedPosition)return {minutes:null,text:'Unavailable (estimated position)'};
    if(group.finished)return {minutes:null,text:'Finished'};
    if(group.waiting)return {minutes:null,text:'Not started'};
    const index=course.holes.findIndex(h=>h.label===group.hole);if(index<0)return {minutes:null,text:'Unavailable'};
    let own=holeFinishedAt(group,course.holes[(index+course.holes.length-1)%course.holes.length].label);
    if(group.players.every(p=>p.done===0))own=wallClockEpoch(group.calculationStart??group.actualStart,event.TimeZone);
    if(!playing){const minutes=Number.isFinite(own)&&own<=now?(now-own)/60000:null;return {minutes,text:Number.isFinite(minutes)?Math.floor(minutes)+' min':'Unavailable'};}
    if(holeCapacity(course,group.hole)>1&&course.shotgun){const peers=course.groups.filter(g=>!g.finished&&!g.waiting&&!g.pendingSubmission&&!g.historyPositionUnknown&&g.hole===group.hole).map(g=>({...g,throwProgress:null,holeAvailable:false})),order=queuePositions(peers,0,1,1,true,holeCapacity(course,group.hole)),slot=order.findIndex(v=>v.group.key===group.key);if(slot>=holeCapacity(course,group.hole)&&!group.throwProgress)return {minutes:null,text:'Preceding group not clear'};const start=group.observedPlayStarts?.[group.hole]??own,minutes=Number.isFinite(start)&&start<=now?(now-start)/60000:null;return {minutes,text:Number.isFinite(minutes)?Math.floor(minutes)+' min':'Unavailable'};}
    if(holeCapacity(course,group.hole)>1){
      const ahead=course.groups.filter(g=>g.key!==group.key&&g.tee&&group.tee&&g.tee<group.tee).sort((a,b)=>b.tee.localeCompare(a.tee)),release=ahead[holeCapacity(course,group.hole)-1],cleared=release?holeFinishedAt(release,group.hole):null;
      if(!group.throwProgress&&release&&!Number.isFinite(cleared))return {minutes:null,text:'Preceding group not clear'};
      const start=Number.isFinite(cleared)?Math.max(own??Infinity,cleared):own,minutes=Number.isFinite(start)&&start<=now?(now-start)/60000:null;return {minutes,text:Number.isFinite(minutes)?Math.floor(minutes)+' min':'Unavailable'};
    }
    if((group.throwProgress||observedPlaying(group,group.hole,now))&&course.groups.some(g=>g.key!==group.key&&!g.finished&&!g.waiting&&g.hole===group.hole&&g.tee&&group.tee&&g.tee<group.tee)){const start=group.observedPlayStarts?.[group.hole],minutes=Number.isFinite(start)&&start<=now?(now-start)/60000:null;return {minutes,text:Number.isFinite(minutes)?'At least '+Math.floor(minutes)+' min (observed)':'Playing; start time unavailable'};}
    if(!group.throwProgress&&!course.shotgun&&course.groups.some(g=>g.key!==group.key&&!g.finished&&!g.waiting&&!g.pendingSubmission&&!g.historyPositionUnknown&&g.hole===group.hole&&g.tee&&group.tee&&g.tee<group.tee))return {minutes:null,text:'Preceding group not clear'};
    const others=course.groups.filter(g=>g.key!==group.key),scheduledAhead=!course.shotgun&&group.tee?others.filter(g=>g.tee&&g.tee<group.tee).sort((a,b)=>b.tee.localeCompare(a.tee)):[];
    let preceding=scheduledAhead.length?scheduledAhead.filter(g=>g.tee===scheduledAhead[0].tee):others;
    if(!scheduledAhead.length){const peers=[group,...others.filter(g=>!g.finished&&!g.waiting&&!g.pendingSubmission&&!g.historyPositionUnknown&&g.hole===group.hole)].map(g=>({...g,throwProgress:null,holeAvailable:false})),order=queuePositions(peers,0,1,1,course.shotgun),index=order.findIndex(p=>p.group.key===group.key);if(index>0)preceding=[order[index-1].group];}
    if(scheduledAhead.length&&preceding.some(g=>!Number.isFinite(holeFinishedAt(g,group.hole))))return {minutes:null,text:'Preceding group not clear'};
    const ahead=preceding.map(g=>holeFinishedAt(g,group.hole)).filter(t=>Number.isFinite(t)&&t<=now);
    if(!Number.isFinite(own)||own>now||!ahead.length)return {minutes:null,text:'Unavailable'};
    const minutes=Math.max(0,(now-Math.max(own,...ahead))/60000);return {minutes,text:Math.floor(minutes)+' min'};
  }
  function holeWarning(minutes,redBackground=false,scheme='stoplight'){if(!Number.isFinite(minutes)||minutes<15)return null;const intensity=Math.min(1,(minutes-15)/5),mix=(a,b,t)=>'#'+a.match(/../g).map((v,i)=>Math.round(parseInt(v,16)+(parseInt(b.match(/../g)[i],16)-parseInt(v,16))*t).toString(16).padStart(2,'0')).join('');if(scheme==='pdga'){const shade=intensity<.5?mix('007fa3','009f95',intensity*2):mix('009f95','cfde20',(intensity-.5)*2);return {intensity,color:shade,detailColor:shade,white:false,ink:intensity>=.75?'#003462':'white'};}return {intensity,color:redBackground?'#ffffff':mix('d97706','dc2626',intensity),detailColor:intensity<.5?mix('facc15','f97316',intensity*2):mix('f97316','dc2626',(intensity-.5)*2),white:redBackground};}
  function resolveTimeZone(event){
    const valid=zone=>{if(typeof zone!=='string'||!zone.trim())return null;try{new Intl.DateTimeFormat('en-US',{timeZone:zone}).format();return zone;}catch{return null;}};
    const supplied=valid(event.timeZone);if(supplied)return supplied;
    if(event.latitude!==null&&event.latitude!==undefined&&event.longitude!==null&&event.longitude!==undefined&&event.latitude!==''&&event.longitude!==''){
      try{if(typeof tzlookup==='function')return valid(tzlookup(Number(event.latitude),Number(event.longitude)));}catch{}
    }return null;
  }
  function eventComplete(event,now=Date.now()){
    if(event?.Complete===true||/^(?:E|complete|completed|ended)$/i.test(String(event?.Status||'')))return true;
    const end=String(event?.EndDate||'').match(/^(\d{4})-(\d{2})-(\d{2})/);if(!end||!event.TimeZone)return false;
    const [year,month,day]=end.slice(1).map(Number),date=Date.UTC(year,month-1,day);
    if(new Date(date).toISOString().slice(0,10)!==end[0])return false;
    const midnight=date+86400000;let actual=midnight;
    try{const fmt=new Intl.DateTimeFormat('en-US',{timeZone:event.TimeZone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
      for(let i=0;i<4;i++){const parts=Object.fromEntries(fmt.formatToParts(new Date(actual)).map(p=>[p.type,p.value]));actual+=midnight-Date.UTC(+parts.year,+parts.month-1,+parts.day,+parts.hour,+parts.minute,+parts.second);}
      return now>actual+48*3600000;
    }catch{return false;}
  }
  function queuePositions(groups,offset,width,previousWidth,oval,capacity=1){
    const progress=g=>{if(Number.isFinite(g.positionProgress))return g.positionProgress;const players=g.players.filter(p=>!p.finished);return players.length?Math.max(...players.map(p=>p.done)):0;};
    const arrival=g=>{const times=g.players.filter(p=>!p.inactive&&p.done===progress(g)).map(p=>{const fallback=p.progressAt??Math.max(0,...Object.values(p.holeFinishes||{})),index=p.holes?.findIndex(h=>h.label===g.hole);return index>=0?p.holeFinishes?.[p.holes[(index+p.holes.length-1)%p.holes.length].label]??fallback:fallback;}).filter(t=>Number.isFinite(t)&&t>0);return times.length?Math.min(...times):Infinity;};
    const ordered=[...groups].sort((a,b)=>(oval&&a.hole&&a.hole===b.hole?Number.isFinite(a.shotgunQueueRank)&&Number.isFinite(b.shotgunQueueRank)&&a.tee===b.tee?a.shotgunQueueRank-b.shotgunQueueRank:0:progress(b)-progress(a))||(!oval&&a.tee&&b.tee?String(a.tee).localeCompare(String(b.tee)):0)||arrival(a)-arrival(b)||(a.actualStart??Infinity)-(b.actualStart??Infinity)||String(a.tee).localeCompare(String(b.tee))||a.key.localeCompare(b.key));
    const lead=offset+width/2,waiting=offset;
    if(ordered.some(g=>g.throwProgress||g.holeAvailable)){
      const playing=ordered.filter((g,i)=>g.throwProgress||g.holeAvailable||i<capacity),queued=ordered.filter(g=>!playing.includes(g));
      const positions=playing.map(group=>({group,t:offset+width*(.1+.8*(group.throwProgress?.fraction??.5)),dy:0,radius:6,onDeck:false,throwTracked:!!group.throwProgress}));
      // Separate confirmed playing groups with nearly identical positions without
      // moving them back into the estimated waiting queue.
      const sorted=[...positions].sort((a,b)=>a.t-b.t||a.group.key.localeCompare(b.group.key));
      for(let i=0;i<sorted.length;){let end=i+1;while(end<sorted.length&&Math.abs(sorted[end].t-sorted[i].t)<width*.1)end++;for(let j=i;j<end;j++)sorted[j].dy=((end-i-1)/2-(j-i))*14;i=end;}
      return [...positions.sort((a,b)=>b.t-a.t||a.group.key.localeCompare(b.group.key)),...queued.map((group,index)=>({group,t:waiting,dy:((queued.length-1)/2-index)*14,radius:6,onDeck:index===0}))];
    }
    const slots=Math.min(capacity,ordered.length);return ordered.map((group,index)=>({group,t:index<slots?lead:waiting,dy:index<slots?((slots-1)/2-index)*14:((ordered.length-slots-1)/2-(index-slots))*14,radius:6,onDeck:index===slots}));
  }
  function pack(data){return {...data,model:{...data.model,courses:data.model.courses.map(c=>({...c,layouts:[...c.layouts]}))}};}
  function historyKey(course,group){return JSON.stringify([course,group]);}
  function historyStates(data){return data.model.courses.flatMap(c=>c.groups.map(g=>[c.key,g.key,{waiting:!!g.waiting,finished:!!g.finished,pendingSubmission:!!g.pendingSubmission,hole:g.hole||null,throwProgress:g.throwProgress||null,observedPlayStarts:g.observedPlayStarts||{},calculationStart:g.calculationStart??null,calculationEnd:g.calculationEnd??null,actualStart:g.actualStart??null,disagreement:!!g.disagreement,players:g.players.map(p=>[String(p.resultId||p.name),p.done,p.hole,p.started,p.finished,p.inactive,p.scoreToPar,p.lastScoreAt,p.progressAt,p.holeFinishes,p.submitted,p.submittedAt])}]));}
  function mergeHistoryRows(before,after){const rows=new Map(before.map(r=>[historyKey(r[0],r[1]),r]));for(const row of after){const key=historyKey(row[0],row[1]);if(row[2]===null)rows.delete(key);else rows.set(key,row);}return [...rows.values()];}
  function captureHistory(previous,data,event,round,at){
    const same=previous?.event===event&&previous.round===round&&previous.timingVersion===timingVersion,record=same?{...previous,snapshots:previous.snapshots.filter(s=>s.at!==at)}:{event,round,timingVersion,snapshots:[]};
    const rows=historyStates(data),prior=record.snapshots.reduce((all,s)=>mergeHistoryRows(all,s.groups),[]),old=new Map(prior.map(r=>[historyKey(r[0],r[1]),r])),current=new Map(rows.map(r=>[historyKey(r[0],r[1]),r]));
    const delta=rows.filter(row=>JSON.stringify(old.get(historyKey(row[0],row[1])))!==JSON.stringify(row));for(const row of prior)if(!current.has(historyKey(row[0],row[1])))delta.push([row[0],row[1],null]);
    const template=pack(data),courses=new Map((record.template?.model.courses||[]).map(c=>[c.key,c]));for(const course of template.model.courses){const old=courses.get(course.key),groups=new Map((old?.groups||[]).map(g=>[g.key,g]));for(const g of course.groups){const previous=groups.get(g.key),players=new Map((previous?.players||[]).map(p=>[String(p.resultId||p.name),p]));for(const p of g.players)players.set(String(p.resultId||p.name),p);groups.set(g.key,{...g,players:[...players.values()]});}courses.set(course.key,{...course,groups:[...groups.values()],layouts:[...new Map([...(old?.layouts||[]),...course.layouts])]});}record.template={...template,model:{...template.model,courses:[...courses.values()]}};
    if(record.snapshots.at(-1)?.at===at)record.snapshots.pop();record.snapshots.push({at,groups:record.snapshots.length?delta:rows});record.updated=at;return record;
  }
  function trimHistory(store,limit=2*1024*1024){const entries=[...(store?.entries||[])].sort((a,b)=>a.updated-b.updated).slice(-3);const dropFirst=entry=>{entry.snapshots[1]={...entry.snapshots[1],groups:mergeHistoryRows(entry.snapshots[0].groups,entry.snapshots[1].groups)};entry.snapshots.shift();};for(const entry of entries)while(entry.snapshots.length>360)dropFirst(entry);while(entries.length&&JSON.stringify({entries}).length*2>limit){if(entries.length>1)entries.shift();else if(entries[0].snapshots.length>1)dropFirst(entries[0]);else entries.shift();}return {entries};}
  function cloneTraffic(data){return {...data,event:{...data.event},model:{...data.model,courses:data.model.courses.map(c=>({...c,layouts:new Map(c.layouts),groups:c.groups.map(g=>({...g,players:g.players.map(p=>({...p,holeFinishes:{...p.holeFinishes}}))}))})),unplaced:[...data.model.unplaced]}};}
  function reconstructHistory(data,at){
    const view=cloneTraffic(data);view.event.Reconstructed=true;
    for(const course of view.model.courses){const kept=[];for(const group of course.groups){const start=wallClockEpoch(group.calculationStart??group.actualStart,view.event.TimeZone),end=wallClockEpoch(group.calculationEnd,view.event.TimeZone),submitted=Number.isFinite(end)&&end<=at&&(!Number.isFinite(start)||end>=start);
        // A confirmed scheduled group can still be waiting without ever opening
        // a scorecard. Keep that known assignment in earlier history; absence of
        // a recorded start must not make it disappear and reappear later.
        const scheduledWaiting=group.waiting&&/^\d{1,2}:\d{2}/.test(group.tee||'');
        let anyKnown=Number.isFinite(start)||scheduledWaiting;for(const p of group.players){p.holeFinishes=Object.fromEntries(Object.entries(p.historyTimingUnavailable?{}:p.holeFinishes||{}).filter(([,t])=>Number.isFinite(t)&&t<=at));const first=Math.max(0,p.holes.findIndex(h=>h.label===group.start));let done=0;for(let i=0;i<p.holes.length;i++)if(Number.isFinite(p.holeFinishes[p.holes[(first+i)%p.holes.length].label]))done=i+1;
          if(done)anyKnown=true;p.done=submitted?p.holes.length:done;p.started=submitted||done>0||Number.isFinite(start)&&start<=at;p.finished=submitted||p.done===p.holes.length;p.inactive=!!p.rosterInactive;if(typeof p.submitted==='boolean')p.submitted=Number.isFinite(p.submittedAt)?p.submittedAt<=at:submitted;p.hole=p.finished?null:p.holes[(first+p.done)%p.holes.length].label;p.throwProgress=null;const historicalScores=p.holes.map(h=>submitted||Number.isFinite(p.holeFinishes[h.label])?p.holeScores?.[h.label]:undefined);p.scoreToPar=relativeScore(historicalScores,p.holes,submitted?p.penalties:0);p.lastScoreAt=Math.max(0,...Object.values(p.holeFinishes))||null;p.progressAt=p.lastScoreAt;}
        group.historyPositionUnknown=!submitted&&group.players.some(p=>p.historyTimingUnavailable)&&group.players.every(p=>p.historyTimingUnavailable||!Object.keys(p.holeFinishes).length);if(group.historyPositionUnknown)anyKnown=true;if(!anyKnown){view.model.unplaced.push(...group.players);continue;}
        group.throwProgress=null;group.finished=group.players.every(p=>p.finished||p.inactive);group.waiting=group.players.filter(p=>!p.inactive).every(p=>!p.started);group.hole=group.players.filter(p=>!p.finished&&!p.inactive).sort((a,b)=>b.done-a.done)[0]?.hole||null;if(!submitted)group.calculationEnd=null;kept.push(mostAdvancedGroup(group));
      }course.groups=kept;}
    return {...view,historySource:'Reconstructed · estimated from score timestamps'};
  }
  function historyView(data,record,at){
    const snapshots=record?.snapshots||[],eligible=snapshots.filter(s=>s.at<=at);if(!eligible.length){if(data.event.CurrentProgressOnly)return {...cloneTraffic(data),model:{...data.model,courses:[],unplaced:[]},historySource:'History unavailable before the first local observation'};return reconstructHistory(data,at);}
    const rows=eligible.reduce((all,s)=>mergeHistoryRows(all,s.groups),[]),states=new Map(rows.map(r=>[historyKey(r[0],r[1]),r[2]])),view=cloneTraffic({...record.template,model:{...record.template.model,courses:record.template.model.courses.map(c=>({...c,layouts:new Map(c.layouts)}))}});
    for(const course of view.model.courses){course.groups=course.groups.filter(g=>states.has(historyKey(course.key,g.key)));for(const g of course.groups){const state=states.get(historyKey(course.key,g.key)),players=new Map(state.players.map(p=>[p[0],p]));Object.assign(g,{...state,players:g.players.filter(p=>players.has(String(p.resultId||p.name)))});for(const p of g.players){const s=players.get(String(p.resultId||p.name));if(s)Object.assign(p,{done:s[1],hole:s[2],started:s[3],finished:s[4],inactive:s[5],scoreToPar:s[6],lastScoreAt:s[7],progressAt:s[8],holeFinishes:s[9]||{},submitted:s[10],submittedAt:s[11]});}}}
    const observedAt=eligible.at(-1).at;let filled=false;
    // Observations preserve exact recorded states, but must not freeze the round
    // when later original score entries are available between observations.
    if(at>observedAt){const reconstructed=reconstructHistory(data,at),latest=new Map(data.model.courses.flatMap(c=>c.groups.map(g=>[historyKey(c.key,g.key),g]))),rebuilt=new Map(reconstructed.model.courses.flatMap(c=>c.groups.map(g=>[historyKey(c.key,g.key),g])));
      for(const course of view.model.courses)for(let i=0;i<course.groups.length;i++){const group=course.groups[i],key=historyKey(course.key,group.key),source=latest.get(key),replacement=rebuilt.get(key);if(!source||!replacement)continue;
        const ids=new Set(group.players.map(p=>String(p.resultId||p.name))),times=[wallClockEpoch(source.calculationStart??source.actualStart,data.event.TimeZone),wallClockEpoch(source.calculationEnd,data.event.TimeZone),...source.players.filter(p=>ids.has(String(p.resultId||p.name))).flatMap(p=>[p.submittedAt,...Object.values(p.holeFinishes||{})])];
        if(!times.some(t=>Number.isFinite(t)&&t>observedAt&&t<=at))continue;
        const players=replacement.players.filter(p=>ids.has(String(p.resultId||p.name)));if(!players.length)continue;
        course.groups[i]=mostAdvancedGroup({...replacement,players});filled=true;
      }
    }
    for(const course of view.model.courses)course.groups=course.groups.map(mostAdvancedGroup);if(filled)view.event.Reconstructed=true;return {...view,historySource:filled?'Recorded snapshots + reconstructed score entries':'Recorded snapshot',observedAt:filled?at:observedAt};
  }
  function historyBounds(data,record,now=Date.now()){
    const groups=(data?.model?.courses.flatMap(c=>c.groups)||[]).map(mostAdvancedGroup),observations=(record?.snapshots||[]).map(s=>s.at).filter(t=>Number.isFinite(t)&&t<=now),pending=groups.some(g=>g.pendingSubmission),allStopped=groups.length>0&&groups.every(g=>g.finished||g.pendingSubmission);
    let pendingEnd=null;
    if(allStopped&&(pending||groups.every(g=>g.players.some(p=>typeof p.submitted==='boolean')))){const finishes=groups.map(g=>pendingCardTiming(g,data.event).end??wallClockEpoch(g.calculationEnd,data.event.TimeZone));
      if(finishes.every(t=>Number.isFinite(t)&&t>0&&t<=now))pendingEnd=Math.max(...finishes)+10*60000;
      else{let rows=[];for(const snapshot of record?.snapshots||[]){if(snapshot.at>now)break;rows=mergeHistoryRows(rows,snapshot.groups);if(rows.length&&rows.every(row=>row[2].finished||row[2].pendingSubmission)){pendingEnd=snapshot.at+10*60000;break;}}}
    }
    if(!pending&&pendingEnd!==null){const submitted=groups.map(g=>wallClockEpoch(g.calculationEnd,data.event.TimeZone));if(submitted.every(t=>Number.isFinite(t)&&t>0))pendingEnd=Math.min(pendingEnd,Math.max(...submitted));}
    if(data?.event.CurrentProgressOnly){const complete=pendingEnd!==null?now>=pendingEnd:groups.length>0&&groups.every(g=>g.finished),end=pendingEnd!==null?Math.min(now,pendingEnd):complete&&observations.length?Math.max(...observations):now,start=observations.filter(t=>t<=end);return {start:start.length?Math.min(...start):end,end,complete};}
    const ends=groups.map(g=>wallClockEpoch(g.calculationEnd,data.event.TimeZone)??Math.max(0,...g.players.flatMap(p=>Object.values(p.holeFinishes||{})))),complete=pendingEnd!==null?now>=pendingEnd:groups.length>0&&groups.every(g=>g.finished)&&ends.every(t=>Number.isFinite(t)&&t>0&&t<=now),end=pendingEnd!==null?Math.min(now,pendingEnd):complete?Math.max(...ends):now;
    const times=groups.flatMap(g=>[wallClockEpoch(g.calculationStart??g.actualStart,data.event.TimeZone),...g.players.flatMap(p=>Object.values(p.holeFinishes||{}))]);times.push(...observations);const valid=times.filter(t=>Number.isFinite(t)&&t<=end);return {start:valid.length?Math.min(...valid):end,end,complete};
  }
  function hasRoundHistory(data,record){return (record?.snapshots?.length||0)>1||!!data?.model?.courses.some(c=>c.groups.some(g=>g.players.some(p=>Object.values(p.holeFinishes||{}).some(Number.isFinite))));}
  function scaledHoles(course){
    const active=course.groups.filter(g=>!g.finished&&!g.waiting&&!g.pendingSubmission&&!g.historyPositionUnknown),indexOf=label=>course.holes.findIndex(h=>h.label===label),count=course.holes.length;
    return course.holes.map((hole,index)=>{
      const onHole=active.filter(g=>g.hole===hole.label);let group=onHole.length?queuePositions(onHole,0,1,1,course.shotgun)[0].group:null;
      if(!group){const next=course.groups.filter(g=>!g.finished).map(g=>{const from=indexOf(g.waiting?(g.start||course.holes[0]?.label):g.hole);let distance=index-from;if(course.shotgun)distance=(distance+count)%count;return {group:g,distance:from<0||distance<0?Infinity:distance};}).filter(v=>Number.isFinite(v.distance)).sort((a,b)=>a.distance-b.distance||String(a.group.tee||'').localeCompare(String(b.group.tee||''))||a.group.key.localeCompare(b.group.key));group=next[0]?.group;}
      if(!group)return hole;
      const entries=group.players.filter(p=>!p.inactive&&!p.finished).map(p=>p.holes.find(h=>h.label===hole.label)).filter(Boolean),pars=entries.filter(h=>Number.isFinite(h.par)&&h.par>0),lengths=entries.filter(h=>h.length>0).map(h=>h.length*(/^(?:m|meters?|metres?)$/i.test(h.units)?3.280839895:1));
      return {...hole,par:pars.length?pars.reduce((sum,h)=>sum+h.par,0)/pars.length:hole.par,distance:lengths.length?lengths.reduce((a,b)=>a+b,0)/lengths.length:hole.distance};
    });
  }
  function unpack(snapshot,event,round){
    if(snapshot?.event!==event||snapshot.round!==round||!snapshot.data?.model?.courses)return null;
    try{return {...snapshot.data,model:{...snapshot.data.model,courses:snapshot.data.model.courses.map(c=>({...c,layouts:new Map(c.layouts)}))}};}catch{return null;}
  }
  function holes(layout){return (layout.Detail||[]).map((h,i)=>({label:clean(h.Label||i+1),par:Number(h.Par)||3,parKnown:Number(h.Par)>0,length:Number(h.Length)>0?Number(h.Length):null,units:layout.Units||'',key:h.Hole||'H'+(i+1),ordinal:Number(h.HoleOrdinal)||i+1}));}
  function relativeScore(scores,holes,penalties=0){
    let played=0,total=Number(penalties||0);if(!Number.isFinite(total))return null;
    for(let i=0;i<holes.length;i++){const score=Number(scores[i]);if(!Number.isFinite(score)||score<=0)continue;
      if(score>=888||holes[i].parKnown===false||!Number.isFinite(holes[i].par))return null;
      total+=score-holes[i].par;played++;
    }return played?total:null;
  }
  function holeDetails(course,label){
    const entries=[...course.layouts.values()].map(layout=>({layout:layout.name,hole:layout.holes.find(h=>h.label===label)})).filter(v=>v.hole);
    const description=h=>`Par ${h.par} · ${h.length?`${h.length} ${/^feet$/i.test(h.units)?'ft':/^meters?$/i.test(h.units)?'m':h.units}`:'Distance unavailable'}`;
    const values=new Set(entries.map(v=>description(v.hole)));
    return `Hole ${label}\n`+(values.size===1?[...values][0]:entries.map(v=>`${v.layout}: ${description(v.hole)}`).join('\n'));
  }
  function groupSummary(group,hole){
    const divisions=[...new Set(group.players.map(p=>clean(p.division)).filter(Boolean))];
    const layouts=group.players.map(p=>clean(p.layout)),sharedLayout=layouts.length&&layouts[0]&&layouts.every(v=>v===layouts[0])?layouts[0]:'';
    const pars=group.players.map(p=>p.holes.find(h=>h.label===hole)?.par),sharedPar=pars.length&&pars.every(v=>Number.isFinite(v)&&v>0&&v===pars[0])?pars[0]:null;
    return {
      heading:`${divisions.length?divisions.join(', ')+' · ':''}Hole ${hole}${sharedPar!==null?' · Par '+sharedPar:''}`,
      layout:sharedLayout?'Layout: '+sharedLayout:'',
      players:group.players.map((p,i)=>`${p.name}${p.inactive?' (no recent scores)':''}${divisions.length>1&&p.division?' ('+p.division+')':''}${p.scoreToPar!==undefined?' · '+(p.scoreToPar===null?'—':p.scoreToPar===0?'E':p.scoreToPar>0?'+'+p.scoreToPar:String(p.scoreToPar)):''}${!sharedLayout&&layouts[i]?' — '+layouts[i]:''}${sharedPar===null&&Number.isFinite(pars[i])?'; par '+pars[i]:''}`)
    };
  }
  function scorecardUrl(event,division,round){
    if(![event,round].every(v=>/^[1-9]\d*$/.test(String(v)))||!/^\w{2,8}$/.test(String(division)))return '';
    return `https://www.pdga.com/live/event/${event}/${encodeURIComponent(division)}/scores?round=${round}`;
  }
  function lastScoreUpdate(group,now=Date.now()){
    const times=group.players.map(p=>p.lastScoreAt??(p.done>0?p.progressAt:null)).filter(t=>Number.isFinite(t)&&t>0);
    if(!times.length)return 'Unavailable';const latest=Math.max(...times);if(latest>now+60000)return 'Unavailable';
    const minutes=Math.max(0,Math.floor((now-latest)/60000));
    if(minutes===0)return 'Just now';if(minutes<60)return `${minutes} min ago`;
    const hours=Math.floor(minutes/60),remainder=minutes%60;
    return hours<24?`${hours} hr${remainder?' '+remainder+' min':''} ago`:`${Math.floor(hours/24)} days${hours%24?' '+hours%24+' hr':''} ago`;
  }
  function groupFooter(panel){
    const favorite=panel.querySelector('[aria-label="Favorite group"]');if(!favorite)return;
    const footer=panel.ownerDocument.createElement('div'),links=panel.ownerDocument.createElement('div');footer.dataset.groupFooter='';footer.style.cssText='display:flex;align-items:center;justify-content:space-between;gap:12px;margin-top:8px';links.style.cssText='display:flex;flex-wrap:wrap;gap:6px;min-width:0';for(const child of [...panel.children])if(child.tagName==='A')links.append(child);favorite.style.margin='0 0 0 auto';favorite.style.flexShrink='0';footer.append(links,favorite);panel.append(footer);
  }
  function bulk(overview,results,event,round,rosterCards=[],assignments=[]){
    if(String(overview?.tournId)!==String(event)||!Array.isArray(overview.liveRounds)||!Array.isArray(overview.liveLayouts)||!Array.isArray(results)||results.some(p=>!Array.isArray(p.liveScores)))throw Error('The event-wide API response could not be verified.');
    overview={...overview,timeZone:resolveTimeZone(overview)};
    const rounds=new Map(overview.liveRounds.filter(r=>String(r.round)===String(round)).map(r=>[String(r.roundId),r]));
    if(!rounds.size)throw Error('No layout assignments were found for the selected round.');
    const layouts=overview.liveLayouts.map(l=>({LayoutID:l.layoutId,CourseID:l.courseId,CourseName:l.courseName,Name:l.name,Units:l.units,Detail:(l.liveLayoutDetails||[]).map(h=>({Hole:h.hole,HoleOrdinal:h.holeOrdinal,Label:h.label,Par:h.par,Length:h.length}))}));
    const layoutMap=new Map(layouts.map(l=>[String(l.LayoutID),l])),selected=new Map(),pools=[],observedCards=new Map();
    // Older keeper cards can omit courseId even though their round's layout
    // identifies the course. Infer only when every linked round agrees.
    const cardCourses=new Map();for(const person of results)for(const score of person.liveScores){const r=rounds.get(String(score.roundId)),course=layoutMap.get(String(r?.layoutId))?.CourseID;if(!r||course==null||!score.liveScorecard)continue;const key=String(score.scorecardId);if(!cardCourses.has(key))cardCourses.set(key,new Set());cardCourses.get(key).add(String(course));if(score.liveScorecard.courseId!=null)cardCourses.get(key).add(String(score.liveScorecard.courseId));}
    results=results.map(person=>({...person,liveScores:person.liveScores.map(score=>{const card=score.liveScorecard,courses=cardCourses.get(String(score.scorecardId));return card&&card.courseId==null&&courses?.size===1?{...score,liveScorecard:{...card,courseId:[...courses][0]}}:score;})}));
    for(const person of results){
      if(String(person.tournId)!==String(event))throw Error('The API returned a player from a different event.');
      const valid=(person.liveScores||[]).filter(s=>{
        const card=s.liveScorecard,r=rounds.get(String(s.roundId));
        return r&&String(s.resultId)===String(person.resultId)&&!s.removedFromScorecard&&card&&!card.deletedAt&&String(card.tournId)===String(event)&&String(card.round)===String(round)&&String(card.scorecardId)===String(s.scorecardId)&&String(card.courseId)===String(layoutMap.get(String(r.layoutId))?.CourseID);
      }).sort((a,b)=>(b.liveHoleScores||[]).filter(h=>Number(h.score)>0&&Number(h.score)<888).length-(a.liveHoleScores||[]).filter(h=>Number(h.score)>0&&Number(h.score)<888).length||Number(!!b.authoritative)-Number(!!a.authoritative)||(Date.parse(b.createdAt)||0)-(Date.parse(a.createdAt)||0)||Number(b.scoreId)-Number(a.scoreId));
      if(valid.length)selected.set(String(person.resultId),{person,score:valid[0],versions:valid});
      for(const score of valid)observedCards.set(String(score.scorecardId),score.liveScorecard);
    }
    // A player's latest score may come from a different keeper's version of the
    // same playing card. Link active players through explicit keeper identity.
    const evidence=scorecardGroups(rosterCards,[{scores:results.map(person=>({ResultID:person.resultId,LiveResultID:person.resultId,Name:clean(person.firstName+' '+person.lastName)}))}]);
    const parents=new Map([...selected.keys()].map(id=>[id,id])),confirmed=new Map([...selected.keys()].map(id=>[id,evidence.get(id)?.key]));
    const find=id=>{let root=id;while(parents.get(root)!==root)root=parents.get(root);while(id!==root){const next=parents.get(id);parents.set(id,root);id=next;}return root;};
    const join=(a,b)=>{a=find(a);b=find(b);if(a===b||(confirmed.get(a)||confirmed.get(b))&&confirmed.get(a)!==confirmed.get(b))return;parents.set(b,a);confirmed.set(a,confirmed.get(a)||confirmed.get(b));};
    const activeCards=new Map();
    for(const [id,{score}]of selected){const key=String(score.scorecardId);if(!activeCards.has(key))activeCards.set(key,[]);activeCards.get(key).push(id);}
    for(const members of activeCards.values())for(const id of members.slice(1))join(members[0],id);
    for(const [id,{score}]of selected){
      const card=score.liveScorecard,keeper=String(card.resultId),other=selected.get(keeper)?.score,otherCard=other?.liveScorecard;
      if(!card.volunteer&&otherCard&&String(card.courseId)===String(otherCard.courseId)&&clean(card.teeTime)&&clean(card.teeTime)===clean(otherCard.teeTime)&&clean(card.teeStart||'1')===clean(otherCard.teeStart||'1'))join(id,keeper);
    }
    // In a non-flex tee-time event, one course/start/time slot is one playing
    // card even when each actual entrant uses an independent keeper version.
    if(overview.flexStart===false){
      const starts=new Map(),slots=new Map();for(const {score}of selected.values()){const card=score.liveScorecard,key=String(card.courseId);if(!starts.has(key))starts.set(key,new Set());starts.get(key).add(clean(card.teeStart||'1'));}
      for(const [id,{score}]of selected){const card=score.liveScorecard;if(!/^\d{1,2}:\d{2}/.test(clean(card.teeTime)))continue;const key=JSON.stringify([String(card.courseId),clean(card.teeStart||'1'),clean(card.teeTime)]);if(!slots.has(key))slots.set(key,[]);slots.get(key).push(id);}
      for(const ids of slots.values()){const card=selected.get(ids[0]).score.liveScorecard;if(starts.get(String(card.courseId))?.size!==1&&ids.length>5)continue;for(const id of ids.slice(1))join(ids[0],id);}
    }
    // Independent keepers may expose only their own version of one playing card.
    // Require sustained matching score-entry times as well as the same tee slot;
    // a matching tee time alone is not evidence of shared membership.
    const entries=[...selected];
    for(let i=0;i<entries.length;i++)for(let j=i+1;j<entries.length;j++){
      const [a,{score:x}]=entries[i],[b,{score:y}]=entries[j],xc=x.liveScorecard,yc=y.liveScorecard;
      if(find(a)===find(b)||xc.volunteer||yc.volunteer||String(xc.courseId)!==String(yc.courseId)||!clean(xc.teeTime)||clean(xc.teeTime)!==clean(yc.teeTime)||clean(xc.teeStart||'1')!==clean(yc.teeStart||'1'))continue;
      const times=s=>new Map((s.liveHoleScores||[]).filter(h=>Number(h.score)>0&&Number(h.score)<888).map(h=>[Number(h.holeOrdinal),Date.parse(h.createDate)]).filter(([,t])=>Number.isFinite(t)));
      const xt=times(x),yt=times(y),shared=[...xt].filter(([h])=>yt.has(h)),matching=shared.filter(([h,t])=>Math.abs(t-yt.get(h))<=120000);
      if(shared.length>=6&&matching.length>=6&&matching.length/shared.length>=.8)join(a,b);
    }
    const witnessed=new Map();for(const [id,card]of evidence){if(!selected.has(id))continue;if(!witnessed.has(card.key))witnessed.set(card.key,[]);witnessed.get(card.key).push(id);}
    for(const members of witnessed.values()){
      const courses=new Set(members.map(id=>String(selected.get(id).score.liveScorecard.courseId)));
      if(courses.size===1)for(const id of members.slice(1))join(members[0],id);
    }
    // A withdrawn player's older full roster can overlap the remaining group's
    // newer roster. Reconcile only with explicit roster and clear later progress.
    const byName=new Map();for(const [id,{person}]of selected){const key=nameKey(person.firstName+' '+person.lastName);if(!byName.has(key))byName.set(key,[]);byName.get(key).push(id);}
    const progress=id=>{const score=selected.get(id).score,holes=(score.liveHoleScores||[]).filter(h=>Number(h.score)>0);return {done:holes.length,at:Math.max(0,...holes.map(h=>Date.parse(h.createDate)||0))||Date.parse(score.createdAt)||0};};
    for(const card of rosterCards){
      const ids=card.players.map(name=>byName.get(nameKey(name))).map(matches=>matches?.length===1?matches[0]:null);if(ids.length<3||ids.some(id=>!id))continue;
      if(new Set(ids.map(id=>String(selected.get(id).score.liveScorecard.courseId))).size!==1)continue;
      const stopped=ids.some(id=>{const p=progress(id),peers=ids.filter(other=>other!==id),ahead=peers.filter(other=>{const q=progress(other);return p.at>0&&q.done>=p.done+2&&q.at-p.at>=20*60000;});return ahead.length>=2&&ahead.length>peers.length/2;});
      if(stopped)for(const id of ids.slice(1))join(ids[0],id);
    }
    // Repair tiny fragments using actual membership in an earlier valid keeper
    // version. Never merge by size/proximity, or absorb only part of another card.
    const versionRosters=new Map();for(const [id,{versions}]of selected)for(const score of versions){const key=String(score.scorecardId);if(!versionRosters.has(key))versionRosters.set(key,new Set());versionRosters.get(key).add(id);}
    const component=id=>[...selected.keys()].filter(other=>find(other)===find(id));
    for(const id of selected.keys()){
      const source=component(id);if(source.length>2)continue;const candidates=new Map(),card=selected.get(id).score.liveScorecard;
      for(const roster of versionRosters.values()){
        if(roster.size<3||!source.every(member=>roster.has(member)))continue;
        const members=[...roster];if(!members.every(member=>{const current=selected.get(member).score.liveScorecard;return String(current.courseId)===String(card.courseId)&&clean(current.teeTime)===clean(card.teeTime)&&clean(current.teeStart||'1')===clean(card.teeStart||'1')&&component(member).every(peer=>roster.has(peer));}))continue;
        candidates.set(JSON.stringify(members.sort()),members);
      }
      if(candidates.size===1){const members=[...candidates.values()][0];for(const member of members.slice(1))join(members[0],member);}
    }
    const timingReconciled=new Set(),fragments=[...new Set([...selected.keys()].map(find))].map(component).filter(ids=>ids.length<=5),fragmentTimes=ids=>{const times=new Map();for(const id of ids){const {score}=selected.get(id),layout=layoutMap.get(String(rounds.get(String(score.roundId)).layoutId)),entries={};for(const h of score.liveHoleScores||[]){const label=layout.Detail.find(d=>Number(d.HoleOrdinal)===Number(h.holeOrdinal))?.Label,time=Date.parse(h.createDate);if(label&&Number(h.score)>0&&Number(h.score)<888&&Number.isFinite(time))entries[label]=time;}if(bulkEnteredTimes(entries))continue;for(const [label,t]of Object.entries(entries))times.set(label,Math.min(times.get(label)??Infinity,t));}return times;},fragmentRows=fragments.map(ids=>({ids,card:selected.get(ids[0]).score.liveScorecard,times:fragmentTimes(ids)})),links=fragmentRows.map(()=>new Set());
    for(let a=0;a<fragmentRows.length;a++)for(let b=a+1;b<fragmentRows.length;b++){const x=fragmentRows[a],y=fragmentRows[b];if(x.ids.length>2&&y.ids.length>2)continue;if(String(x.card.courseId)!==String(y.card.courseId)||clean(x.card.teeStart||'1')!==clean(y.card.teeStart||'1'))continue;const openedTogether=Math.abs(Date.parse(x.card.createdAt)-Date.parse(y.card.createdAt))<=30000;if(matchingCardTimes(x.times,y.times)||openedTogether&&(matchingCardTimes(x.times,y.times,true)||!x.card.volunteer&&!y.card.volunteer&&clean(x.card.teeTime)&&clean(x.card.teeTime)===clean(y.card.teeTime)&&matchingDelayedEntries(x.times,y.times))){links[a].add(b);links[b].add(a);}}
    const visited=new Set();for(let i=0;i<fragmentRows.length;i++){if(visited.has(i))continue;const cluster=[],pending=[i];while(pending.length){const n=pending.pop();if(visited.has(n))continue;visited.add(n);cluster.push(n);pending.push(...links[n]);}const members=cluster.flatMap(n=>fragmentRows[n].ids);if(cluster.length<2||members.length>6||!cluster.every(a=>cluster.every(b=>a===b||links[a].has(b))))continue;const before=component(members[0]).length;for(const id of members)join(members[0],id);const merged=component(members[0]);if(merged.length>before)for(const id of merged)timingReconciled.add(id);}
    const rosters=new Map();for(const id of selected.keys()){const key=find(id);if(!rosters.has(key))rosters.set(key,[]);rosters.get(key).push(id);}
    const groupKeyFor=root=>{const members=rosters.get(root),card=members.map(id=>evidence.get(id)).find(Boolean);return card?'tm-'+card.key:'api-card:'+JSON.stringify([...members].sort());};
    const localTime=value=>{if(!value)return null;if(!overview.timeZone){const t=Date.parse(value);return Number.isFinite(t)?t:null;}try{const fields=Object.fromEntries(new Intl.DateTimeFormat('en-US',{timeZone:overview.timeZone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).formatToParts(new Date(value)).map(p=>[p.type,p.value]));return Date.UTC(+fields.year,+fields.month-1,+fields.day,+fields.hour,+fields.minute,+fields.second);}catch{return null;}};
    const timings=new Map(),finishes=new Map();
    for(const [root,members]of rosters){
      const memberSet=new Set(members),names=members.map(id=>clean(selected.get(id).person.firstName+' '+selected.get(id).person.lastName));
      const memberCards=new Set(members.map(id=>String(selected.get(id).score.scorecardId)));const cards=[...observedCards.values()].filter(c=>!c.volunteer&&(memberSet.has(String(c.resultId))||!c.resultId&&memberCards.has(String(c.scorecardId)))&&String(c.courseId)===String(selected.get(members[0]).score.liveScorecard.courseId));
      const rows=cards.map(card=>{const start=localTime(card.createdAt),match=clean(card.teeTime).match(/^(\d{1,2}):(\d{2})/);let scheduledStart=null;
        if(overview.timeZone&&start!==null&&match&&Number(match[1])<24&&Number(match[2])<60){const date=new Date(start);scheduledStart=Date.UTC(date.getUTCFullYear(),date.getUTCMonth(),date.getUTCDate(),Number(match[1]),Number(match[2]));if(scheduledStart-start>12*3600000)scheduledStart-=86400000;}
        return {start,scheduledStart};
      });
      const explicit=rosterCards.filter(c=>c.players.length===names.length&&c.players.every(name=>names.some(n=>nameKey(n)===nameKey(name))));
      const completePlayers=members.filter(id=>{const score=selected.get(id).score,layout=layoutMap.get(String(rounds.get(String(score.roundId)).layoutId));const played=new Set((score.liveHoleScores||[]).filter(h=>Number(h.score)>0).map(h=>Number(h.holeOrdinal)));return !!score.submittedAt&&layout.Detail.length>0&&layout.Detail.every((h,i)=>played.has(Number(h.HoleOrdinal)||i+1));});
      const submitted=explicit.filter(c=>Number.isFinite(c.end));
      const apiEnds=cards.filter(c=>c.submitted&&c.submittedAt).map(c=>localTime(c.submittedAt)).filter(Number.isFinite);
      const ends=apiEnds.length?apiEnds:submitted.map(c=>c.end);
      const end=PDGAPlayTimes.firstSubmission(ends);
      finishes.set(root,{end,complete:submitted.length>0||completePlayers.length===members.length||completePlayers.length>=2&&completePlayers.length>members.length/2});
      if(!rows.length){for(const id of members){const card=selected.get(id).score.liveScorecard,start=localTime(card.createdAt),match=clean(card.teeTime).match(/^(\d{1,2}):(\d{2})/);let scheduledStart=null;if(overview.timeZone&&start!==null&&match){const d=new Date(start);scheduledStart=Date.UTC(d.getUTCFullYear(),d.getUTCMonth(),d.getUTCDate(),Number(match[1]),Number(match[2]));}rows.push({start,scheduledStart});}}
      // API card timestamps carry UTC offsets. Prefer them to page clocks whose
      // displayed time zone may be omitted or differ from the event's zone.
      const pageTimingFallback=!rows.some(c=>Number.isFinite(c.start));
      if(pageTimingFallback&&overview.timeZone&&explicit.some(c=>Number.isFinite(c.start)))rows.splice(0,rows.length,...explicit);
      // Missing player/keeper timestamps never establish the late-start exception.
      const covered=new Set(cards.filter(c=>Number.isFinite(localTime(c.createdAt))).map(c=>String(c.resultId)));
      if(pageTimingFallback)for(const card of explicit)if(Number.isFinite(card.start)){const id=members.find(id=>nameKey(selected.get(id).person.firstName+' '+selected.get(id).person.lastName)===nameKey(card.author));if(id)covered.add(id);}
      timings.set(root,PDGAPlayTimes.startTimes(rows,{completeCoverage:members.every(id=>covered.has(id))}));
    }
    const cardGroups=new Map();
    for(const [id,{person,score,versions=[]}]of selected){
      const r=rounds.get(String(score.roundId)),layout=layoutMap.get(String(r.layoutId)),card=score.liveScorecard;
      const originalEntries=new Map();for(const version of versions){const other=version.liveScorecard;if(String(version.roundId)!==String(score.roundId)||String(other.courseId)!==String(card.courseId)||clean(other.teeTime)!==clean(card.teeTime)||clean(other.teeStart)!==clean(card.teeStart))continue;for(const h of version.liveHoleScores||[]){if(!(Number(h.score)>0&&Number(h.score)<888))continue;const label=layout.Detail.find(d=>Number(d.HoleOrdinal)===Number(h.holeOrdinal))?.Label,time=Date.parse(h.createDate);if(label&&Number.isFinite(time))originalEntries.set(label,Math.min(originalEntries.get(label)??Infinity,time));}}
      const holeScores=[];for(const h of score.liveHoleScores||[])holeScores[Number(h.holeOrdinal)-1]=h.score;
      const timing=timings.get(find(id));
      cardGroups.set(id,{key:groupKeyFor(find(id)),rosterConfirmed:evidence.has(id),tee:card.teeTime||'',start:card.teeStart||'',actualStart:timing.actualStart,calculationStart:timing.start,playerCreated:true,groupingBasis:!evidence.has(id)&&timingReconciled.has(id)?'Closely matching original score-entry times':null});
      pools.push({tee_times:!card.teeStart||String(card.teeStart)==='1',layouts:[layout],scores:[{ResultID:person.resultId,LiveResultID:person.resultId,Name:clean(person.firstName+' '+person.lastName),Division:person.division,Place:person.place,Tied:person.tied,LayoutID:r.layoutId,HasGroupAssignment:0,RoundStarted:score.tjingSource?(holeScores.some(n=>Number(n)>0)?1:0):1,Completed:typeof score.currentCompleted==='boolean'?score.currentCompleted:!!score.submittedAt,SubmittedAt:score.submittedAt,ProgressAt:Math.max(0,...(score.liveHoleScores||[]).filter(h=>Number(h.score)>0&&Number(h.score)<888).map(h=>Date.parse(h.createDate)||0))||Date.parse(score.createdAt)||null,ScoreRecordAt:Math.max(0,...(score.liveHoleScores||[]).filter(h=>Number(h.score)>0&&Number(h.score)<888).map(h=>Date.parse(h.updateDate)||Date.parse(h.createDate)||0))||null,Penalties:score.penalties,ThrowRecords:(score.liveScoreThrows||[]).filter(t=>String(t.scoreId)===String(score.scoreId)),HistoryTimingUnavailable:!!score.tjingSource||bulkEnteredTimes(Object.fromEntries(originalEntries)),HoleFinishes:Object.fromEntries(originalEntries),HoleScores:holeScores}]});
    }
    const assigned=new Set();
    // Recover roster-confirmed cardmates whose own API score is still missing.
    for(const [id,card]of evidence){if(selected.has(id))continue;const person=results.find(p=>String(p.resultId)===id);if(!person)continue;const anchors=[...selected.keys()].filter(peer=>evidence.get(peer)?.key===card.key);if(!anchors.length||new Set(anchors.map(peer=>String(selected.get(peer).score.liveScorecard.courseId))).size!==1)continue;const course=String(selected.get(anchors[0]).score.liveScorecard.courseId),choices=[...rounds.values()].filter(r=>r.division===person.division&&(r.pool||null)===(person.pool||null)&&String(layoutMap.get(String(r.layoutId))?.CourseID)===course);if(choices.length!==1)continue;const layout=layoutMap.get(String(choices[0].layoutId)),root=find(anchors[0]),timing=timings.get(root);cardGroups.set(id,{key:groupKeyFor(root),rosterConfirmed:true,tee:card.tee||selected.get(anchors[0]).score.liveScorecard.teeTime||'',start:card.start||selected.get(anchors[0]).score.liveScorecard.teeStart||'',actualStart:timing.actualStart,calculationStart:timing.start,playerCreated:true});pools.push({tee_times:!card.start||card.start==='1',layouts:[layout],scores:[{ResultID:person.resultId,LiveResultID:person.resultId,Name:clean(person.firstName+' '+person.lastName),Division:person.division,LayoutID:layout.LayoutID,HasGroupAssignment:1,RoundStarted:0,Completed:0,RosterInactive:!!person.dnf,HoleScores:[]}]});assigned.add(id);}
    for(const entry of assignments){const person=results.find(p=>String(p.resultId)===String(entry.liveResult?.resultId));if(!person||person.dnf||selected.has(String(person.resultId))||assigned.has(String(person.resultId)))continue;
      const histories=(entry.resultRoundHistory||[]).filter(h=>String(h.round)===String(round)&&String(h.resultId)===String(person.resultId)&&/^\d{1,2}:\d{2}/.test(h.teeTime||''));
      const choices=[...rounds.values()].filter(r=>r.division===person.division&&(r.pool||null)===(person.pool||null));if(histories.length!==1||choices.length!==1)continue;
      const h=histories[0],layout=layoutMap.get(String(choices[0].layoutId));if(!layout)continue;
      pools.push({tee_times:!h.teeStart||String(h.teeStart)==='1',layouts:[layout],scores:[{ResultID:person.resultId,LiveResultID:person.resultId,Name:clean(person.firstName+' '+person.lastName),Division:person.division,Place:person.place,Tied:person.tied,LayoutID:layout.LayoutID,TeeTime:h.teeTime,TeeStart:h.teeStart||layout.Detail[0]?.Label||'1',HasGroupAssignment:1,RoundStarted:0,Completed:0,HoleScores:[]}]});assigned.add(String(person.resultId));
    }
    const unrecorded=results.filter(p=>!selected.has(String(p.resultId))&&!assigned.has(String(p.resultId))).map(p=>({ResultID:p.resultId,Name:clean(p.firstName+' '+p.lastName)}));
    const roundChoices=Object.fromEntries([...new Set(overview.liveRounds.map(r=>Number(r.round)))].sort((a,b)=>a-b).map(n=>[n,{Number:n,Label:n===12?'Finals':n===11?'Semifinals':n===13?'Playoff':'Round '+n,Date:Number(overview.rounds)===1?String(overview.startDate||'').slice(0,10):''}]));
    const rendered=model(pools,cardGroups);rendered.unplaced.push(...unrecorded);
    for(const course of rendered.courses){for(const group of [...course.groups]){if(!group.waiting)continue;const matches=course.groups.filter(g=>!g.waiting&&g.tee===group.tee&&g.start===group.start);if(matches.length===1){matches[0].players.push(...group.players);course.groups=course.groups.filter(g=>g!==group);}}}
    const finishedGroups=new Map([...rosters].map(([root])=>[groupKeyFor(root),finishes.get(root)]));
    for(const course of rendered.courses)for(const group of course.groups){const finish=finishedGroups.get(group.key);group.calculationEnd=finish?.end??null;if(finish?.complete&&Number.isFinite(finish.end)){group.finished=true;group.waiting=false;group.hole=null;}}
    return {event:{TournamentId:event,Name:clean(overview.officialName||overview.liveTournament?.tournamentName),RoundsList:roundChoices,TimeZone:overview.timeZone||'UTC',TimingBasis:overview.timeZone?'event':'recorded',EndDate:overview.endDate,Status:overview.status||overview.liveTournament?.status},model:rendered};
  }
  const nameKey=value=>clean(value).normalize('NFKC').toLowerCase();
  function visibleDivisions(overview,round,hidden=new Set()){return [...new Set(overview.liveRounds.filter(r=>String(r.round)===String(round)).filter(r=>{const layout=overview.liveLayouts.find(l=>String(l.layoutId)===String(r.layoutId));if(!layout)return true;const name=clean(layout.courseName),key=Number(layout.courseId)>0?'id:'+layout.courseId:name?'name:'+name.toLowerCase():'layout:'+layout.layoutId;return !hidden.has(key)&&!hidden.has(key+'|layout:'+encodeURIComponent(r.layoutId));}).map(r=>r.division))];}
  function currentProgress(overview,results,pools,event,round,hidden=new Set(),rosterCards=[]){
    const rounds=new Set(overview.liveRounds.filter(r=>String(r.round)===String(round)).map(r=>String(r.roundId))),rows=new Map();
    for(const pool of pools){if(!Array.isArray(pool.scores)||!Array.isArray(pool.layouts))throw Error('Current division scores could not be verified.');for(const row of pool.scores){if(!rounds.has(String(row.RoundID))||String(row.Round)!==String(round))throw Error('Current scores returned a different round.');if(!results.some(p=>String(p.resultId)===String(row.ResultID)&&String(p.tournId)===String(event)))throw Error('Current scores returned an unknown player.');rows.set(String(row.ResultID)+':'+String(row.RoundID),row);}}
    const enriched=results.map(person=>({...person,liveScores:(person.liveScores||[]).flatMap(score=>{if(!rounds.has(String(score.roundId)))return [score];const row=rows.get(String(person.resultId)+':'+String(score.roundId));if(!row)return score.tjingSource?[score]:[];const values=Array.isArray(row.HoleScores)?row.HoleScores:String(row.Scores||'').split(',');return [{...score,currentCompleted:Number(row.Completed)>0,submittedAt:Number(row.Completed)>0?score.submittedAt:null,liveHoleScores:values.map((value,index)=>({holeOrdinal:index+1,score:Number(value)||0}))}];})}));
    const data=bulk(overview,enriched,event,round,rosterCards),placed=new Set(data.model.courses.flatMap(c=>c.groups.flatMap(g=>g.players.map(p=>String(p.resultId))))),extra=model(pools.map(pool=>({...pool,scores:pool.scores.filter(p=>!placed.has(String(p.ResultID))).map(p=>({...p,LiveResultID:p.ResultID}))})));
    for(const course of extra.courses){const existing=data.model.courses.find(c=>c.key===course.key);if(existing){for(const [id,layout]of course.layouts)existing.layouts.set(id,layout);existing.groups.push(...course.groups);}else data.model.courses.push(course);for(const g of course.groups)for(const p of g.players)placed.add(String(p.resultId));}
    const byPerson=new Map([...rows.values()].map(row=>[String(row.ResultID),row]));data.model.unplaced=data.model.unplaced.filter(p=>!placed.has(String(p.ResultID||p.resultId)));for(const c of data.model.courses)for(const g of c.groups)for(const p of g.players){const row=byPerson.get(String(p.resultId));if(row){p.started=Number(row.RoundStarted)>0||p.done>0||p.finished;const place=Number(row.RunningPlace??row.Place??row.Position);if(place>0){p.place=place;p.tied=row.Tied===true||Number(row.Tied)>0;}}const value=row?.ScorecardUpdatedAt;if(value)p.lastScoreAt=Date.parse(/[zZ]|[+-]\d\d:\d\d$/.test(value)?value:value.replace(' ','T')+'Z')||null;}
    if(hidden.size){const omitted=new Set(results.filter(person=>{const scores=(person.liveScores||[]).filter(s=>rounds.has(String(s.roundId))&&s.liveScorecard);return scores.length&&scores.every(s=>hidden.has('id:'+s.liveScorecard.courseId));}).map(p=>String(p.resultId)));data.model.unplaced=data.model.unplaced.filter(p=>!omitted.has(String(p.ResultID||p.resultId)));}
    for(const c of data.model.courses)for(const g of c.groups)g.waiting=g.players.every(p=>!p.started&&p.done===0);data.event.CurrentProgressOnly=true;return data;
  }
  function scorecardGroups(cards,pools){
    const people=new Map(),rosters=new Map(),conflicts=new Set(),members=new Map();
    for(const pool of pools)for(const p of pool.scores||[]){const key=nameKey(p.Name||[p.FirstName,p.LastName].join(' '));if(!people.has(key))people.set(key,new Map());people.get(key).set(String(p.ResultID),p);}
    for(const card of cards){const ids=card.players.map(name=>people.get(nameKey(name))).map(found=>found?.size===1?[...found.keys()][0]:null);if(!ids.length||ids.some(id=>!id))continue;
      const key=JSON.stringify([...new Set(ids)].sort());if(!rosters.has(key))rosters.set(key,[]);rosters.get(key).push(card);
      for(const id of ids){if(members.has(id)&&members.get(id)!==key)conflicts.add(id);members.set(id,key);}
    }
    // A filtered/older two-player keeper roster must not invalidate its unique
    // fuller TM roster. Retain ambiguity when two different full cards claim it.
    for(const key of [...rosters.keys()]){const ids=JSON.parse(key);if(ids.length>2)continue;const fuller=[...rosters.keys()].filter(other=>{const members=JSON.parse(other);return members.length>ids.length&&ids.every(id=>members.includes(id));});if(fuller.length===1)rosters.delete(key);}
    members.clear();conflicts.clear();for(const key of rosters.keys())for(const id of JSON.parse(key)){if(members.has(id)&&members.get(id)!==key)conflicts.add(id);members.set(id,key);}
    const result=new Map();for(const [key,list]of rosters){const ids=JSON.parse(key);if(ids.some(id=>conflicts.has(id)))continue;
      const holes=[...new Set(list.map(c=>c.startingHole).filter(Boolean))],scheduled=[...new Set(list.map(c=>c.tee?.split(/[·\u00b7]/)[0].trim()).filter(Boolean))],starts=list.map(c=>c.start).filter(Number.isFinite);
      if(holes.length>1)continue;
      const actualStart=starts.length?Math.min(...starts):null;
      const entry={key:'scorecard:'+key,start:holes[0]||'',tee:scheduled.length===1?scheduled[0]?.match(/\d{1,2}:\d{2}/)?.[0]||'':'',actualStart,playerCreated:true};
      for(const id of ids)result.set(id,entry);
    }return result;
  }
  function model(pools,cardGroups=new Map()){
    const courses=new Map(),seen=new Set(),unplaced=[];
    for(const pool of pools){
      const layouts=new Map((pool.layouts||[]).map(l=>[String(l.LayoutID),l]));
      for(const player of pool.scores||[]){
        const identity=String(player.ResultID);if(seen.has(identity))continue;seen.add(identity);
        const layout=layouts.get(String(player.LayoutID)),detail=layout&&holes(layout);
        if(!detail?.length){unplaced.push(player);continue;}
        const courseName=clean(layout.CourseName),courseKey=Number(layout.CourseID)>0?'id:'+layout.CourseID:courseName?'name:'+courseName.toLowerCase():'layout:'+layout.LayoutID;
        if(!courses.has(courseKey))courses.set(courseKey,{key:courseKey,name:courseName||'Unnamed course',layouts:new Map(),groups:new Map()});
        const course=courses.get(courseKey);course.layouts.set(String(layout.LayoutID),{name:layout.Name,holes:detail});
        // CardNum is the player's position within a card, NOT a group ID.
        const fromCard=cardGroups.get(identity),tee=clean(fromCard?.tee||player.TeeTime||pool.shotgun_time),start=clean(fromCard?.start||player.TeeStart)||detail[0].label;
        if(!fromCard&&(!Number(player.HasGroupAssignment)||!tee)){unplaced.push(player);continue;}
        const key=fromCard?.key||JSON.stringify([tee,start]);
        if(!course.groups.has(key))course.groups.set(key,{key,tee,start,actualStart:fromCard?.actualStart,calculationStart:fromCard?.calculationStart,playerCreated:!!fromCard,groupingBasis:fromCard?.groupingBasis,rosterConfirmed:!!fromCard?.rosterConfirmed,players:[],shotgun:!pool.tee_times});
        const group=course.groups.get(key),exact=detail.findIndex(h=>h.label===start),index=exact>=0?exact:detail.findIndex(h=>h.label===start.replace(/[A-Z]$/i,''));
        const first=index<0?0:index,scores=Array.isArray(player.HoleScores)?player.HoleScores:String(player.Scores||'').split(',');
        let done=0;while(done<detail.length&&Number(scores[(first+done)%detail.length])>0)done++;
        group.players.push({rosterInactive:!!player.RosterInactive,inactive:!!player.RosterInactive,resultId:player.LiveResultID,name:clean(player.Name||[player.FirstName,player.LastName].join(' ')),division:player.Division,place:Number(player.RunningPlace??player.Place??player.Position)||null,tied:player.Tied===true||Number(player.Tied)>0,submitted:Number(player.Completed)>0,submittedAt:Date.parse(player.SubmittedAt)||null,layout:layout.Name,layoutId:String(player.LayoutID),penalties:Number(player.Penalties)||0,holeScores:Object.fromEntries(detail.map((h,i)=>[h.label,Number(scores[i])]).filter(([,n])=>Number.isFinite(n)&&n>0&&n<888)),holes:detail,done,progressAt:player.ProgressAt,lastScoreAt:player.ScoreRecordAt,scoreToPar:relativeScore(scores,detail,player.Penalties),historyTimingUnavailable:player.HistoryTimingUnavailable===true,holeFinishes:player.HoleFinishes||{},throwProgress:throwProgress(player.ThrowRecords,detail[(first+done)%detail.length]),started:Number(player.RoundStarted)>0||Number.isFinite(fromCard?.actualStart),finished:Number(player.Completed)>0||done===detail.length,hole:detail[(first+done)%detail.length].label});
      }
    }
    return {courses:[...courses.values()].map(course=>{
      const labels=new Map();for(const layout of course.layouts.values())for(const h of layout.holes){if(!labels.has(h.label))labels.set(h.label,[]);labels.get(h.label).push(h);}
      course.holes=[...labels].map(([label,holes])=>{const distances=holes.filter(h=>h.length>0).map(h=>h.length*(/^(?:m|meters?|metres?)$/i.test(h.units)?3.280839895:1));return {label,par:holes.reduce((sum,h)=>sum+h.par,0)/holes.length,distance:distances.length?distances.reduce((a,b)=>a+b,0)/distances.length:null};});
      course.groups=[...course.groups.values()].map(group=>{
        for(const player of group.players){
          if(player.finished||!Number.isFinite(player.progressAt))continue;
          const peers=group.players.filter(p=>p!==player),ahead=peers.filter(p=>p.done>=player.done+2&&Number.isFinite(p.progressAt)&&p.progressAt-player.progressAt>=20*60000);
          if(ahead.length>=2&&ahead.length>peers.length/2)player.inactive=true;
        }
        group.finished=group.players.some(p=>p.finished)&&group.players.every(p=>p.finished||p.inactive);group.waiting=group.players.filter(p=>!p.inactive).every(p=>!p.started&&p.done===0);
        const active=group.players.filter(p=>!p.finished&&!p.inactive).sort((a,b)=>b.done-a.done);group.hole=active[0]?.hole||null;
        group.disagreement=new Set(active.map(p=>p.hole)).size>1;group.throwProgress=groupThrowProgress(group);return mostAdvancedGroup(group);
      });
      course.shotgun=isShotgunStart(course.groups);for(const group of course.groups)group.shotgun=course.shotgun;return course;
    }),unplaced};
  }
  function isShotgunStart(groups){
    const assigned=groups.filter(g=>clean(g.start)),starts=new Map();for(const g of assigned)starts.set(clean(g.start),(starts.get(clean(g.start))||0)+1);if(starts.size<=1)return false;
    const times=assigned.flatMap(g=>{const match=clean(g.tee).match(/^(\d{1,2}):(\d{2})/);return match&&Number(match[1])<24&&Number(match[2])<60?[Number(match[1])*60+Number(match[2])]:[];});
    // A staggered tee-time field may have a few exceptional starting holes.
    // Require a substantial common start and several spread-out tee slots.
    if(assigned.length>=6&&Math.max(...starts.values())>=Math.ceil(assigned.length*.8)&&times.length>=Math.ceil(assigned.length*.75)&&new Set(times).size>=4&&Math.max(...times)-Math.min(...times)>=30)return false;
    return true;
  }
  function layoutTracks(courses,split=false){
    if(!split)return courses;
    return courses.flatMap(course=>{const layouts=new Map(course.layouts);if(layouts.size<2)return [course];return [...layouts].map(([id,layout])=>{
      const groups=course.groups.flatMap(group=>{const players=group.players.filter(player=>String(player.layoutId)===String(id));return players.length?[mostAdvancedGroup({...group,players,layoutGroupSize:group.players.length,layoutGroupDivisions:group.players.filter(p=>!p.inactive).map(p=>p.division),finished:players.every(p=>p.finished||p.inactive),waiting:players.filter(p=>!p.inactive).every(p=>!p.started&&!(p.done>0))})]:[];});
      const starts=new Set(groups.map(g=>clean(g.start)).filter(Boolean)),shotgun=isShotgunStart(groups);for(const group of groups)group.shotgun=shotgun;
      let holes=layout.holes.map(h=>({...h,distance:h.distance??(Number(h.length)>0?Number(h.length)*(/^(?:m|meters?|metres?)$/i.test(h.units)?3.280839895:1):null)}));if(!shotgun&&starts.size===1){const first=holes.findIndex(h=>String(h.label)===[...starts][0]);if(first>0)holes=[...holes.slice(first),...holes.slice(0,first)];}
      return {...course,key:course.key+'|layout:'+encodeURIComponent(id),sourceCourseKey:course.key,layoutId:String(id),name:course.name+' — '+layout.name,layouts:new Map([[id,layout]]),shotgun,holes,groups};
    }).filter(course=>course.groups.length);});
  }
  // Stadium oval with straightaways and semicircular ends, parameterized by length.
  function point(t,oval,wrap=false){
    if(!oval&&wrap){
      const straight=440,r=40;let s=Math.max(0,Math.min(1,t))*(2*straight+Math.PI*r);
      if(s<straight)return {x:35+s,y:40,nx:0,ny:-1};s-=straight;
      if(s<Math.PI*r){const a=-Math.PI/2+s/r;return {x:475+r*Math.cos(a),y:80+r*Math.sin(a),nx:Math.cos(a),ny:Math.sin(a)};}s-=Math.PI*r;
      return {x:475-s,y:120,nx:0,ny:1};
    }
    if(!oval)return {x:35+530*t,y:45,nx:0,ny:1};
    const straight=350,r=40,total=2*straight+2*Math.PI*r;let s=((t%1)+1)%1*total;
    if(s<straight)return {x:125+s,y:40,nx:0,ny:-1};s-=straight;
    if(s<Math.PI*r){const a=-Math.PI/2+s/r;return {x:475+r*Math.cos(a),y:80+r*Math.sin(a),nx:Math.cos(a),ny:Math.sin(a)};}s-=Math.PI*r;
    if(s<straight)return {x:475-s,y:120,nx:0,ny:1};s-=straight;
    const a=Math.PI/2+s/r;return {x:125+r*Math.cos(a),y:80+r*Math.sin(a),nx:Math.cos(a),ny:Math.sin(a)};
  }
  function dotPoint(t,spacing,oval,wrap=false){
    const p=point(t,oval,wrap);
    // On the semicircular ends, follow the hole divider on both sides so adjacent
    // queues fan apart instead of overlapping in parallel vertical columns.
    if((oval||wrap)&&Math.abs(p.nx)>1e-8){const direction=Math.abs(p.ny)<1e-8?-1:Math.sign(p.ny);return {...p,x:p.x+p.nx*spacing*direction,y:p.y+p.ny*spacing*direction};}
    return {...p,y:p.y+spacing};
  }
  function trackMotion(from,to,oval,wrap){
    // Rescaling holes or changing queue placement can move a marker slightly
    // backward even when recorded progress increases. That is not a lap.
    let delta=to.t-from.t;if(oval){if(delta>0.5)delta-=1;else if(delta<-.5)delta+=1;}
    const a=point(from.t,oval,wrap),b=point(to.t,oval,wrap),steps=Math.max(2,Math.ceil(Math.abs(delta)*160));
    return Array.from({length:steps+1},(_,i)=>{const u=i/steps,p=point(from.t+delta*u,oval,wrap),x=p.x+(from.x-a.x)*(1-u)+(to.x-b.x)*u,y=p.y+(from.y-a.y)*(1-u)+(to.y-b.y)*u;return {offset:u,transform:`translate(${x-to.x}px,${y-to.y}px)`};});
  }
  function elapsed(date,time,zone,now=Date.now()){
    if(!/^\d{4}-\d\d-\d\d$/.test(date||'')||!/^\d\d:\d\d/.test(time||''))return 'Unavailable';
    try{const fmt=new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}),wall=t=>{const v=Object.fromEntries(fmt.formatToParts(new Date(t)).map(p=>[p.type,p.value]));return Date.UTC(+v.year,+v.month-1,+v.day,+v.hour,+v.minute,+v.second);};const wanted=Date.parse(date+'T'+time.slice(0,5)+':00Z');let actual=wanted;for(let i=0;i<3;i++)actual+=wanted-wall(actual);const minutes=Math.floor((now-actual)/60000);return minutes<0?'Not started':minutes>1440?'Earlier date':`${Math.floor(minutes/60)}:${String(minutes%60).padStart(2,'0')}`;}catch{return 'Unavailable';}
  }
  function groupElapsed(group,event,round,now=Date.now()){
    const used=group.calculationStart!==undefined?group.calculationStart:group.actualStart;
    if(group.finished&&Number.isFinite(group.calculationEnd)&&Number.isFinite(used)){
      const minutes=Math.floor((group.calculationEnd-used)/60000);return minutes<0?'Unavailable':`${Math.floor(minutes/60)}:${String(minutes%60).padStart(2,'0')}`;
    }
    if(Number.isFinite(used)){const recorded=new Date(used).toISOString();return elapsed(recorded.slice(0,10),recorded.slice(11,19),event.TimeZone,now);}
    return group.calculationStart===null?'Unavailable':elapsed(event.RoundsList?.[round]?.Date,group.tee,event.TimeZone,now);
  }
  function runningPlaces(payload,division,round){const pools=Array.isArray(payload?.data)?payload.data:[payload?.data],places=new Map();for(const pool of pools){if(!pool||pool.division!==division||!Array.isArray(pool.scores))throw Error('Live standings returned another division.');for(const row of pool.scores){if(String(row.Round)!==String(round))throw Error('Live standings returned another round.');const place=Number(row.RunningPlace??row.Place??row.Position);if(place>0&&row.ResultID)places.set(String(row.ResultID),{place,tied:row.Tied===true||Number(row.Tied)>0});}}return places;}
  function averagePlayTime(groups){const times=groups.filter(g=>g.finished&&Number.isFinite(g.calculationEnd)&&Number.isFinite(g.calculationStart)&&g.calculationEnd>=g.calculationStart).map(g=>(g.calculationEnd-g.calculationStart)/60000);if(!times.length)return '—';const minutes=Math.round(times.reduce((a,b)=>a+b,0)/times.length);return `${Math.floor(minutes/60)}:${String(minutes%60).padStart(2,'0')}`;}
  function playTimeMetrics(data,now=Date.now()){
    return data.model.courses.flatMap(source=>{
      const course={...source,delays:detectDelays(source,now)},waits=combinedWaiting(course,data.event,now);
      return course.groups.map(g=>{
        const pending=g.pendingSubmission?pendingCardTiming(g,data.event):null;
        const start=wallClockEpoch(g.calculationStart??g.actualStart,data.event.TimeZone),end=pending?pending.end:wallClockEpoch(g.calculationEnd,data.event.TimeZone);
        return {course:course.name,players:g.players.map(p=>clean(p.name).toLocaleLowerCase()),start:g.calculationStart??g.actualStart,actualStart:g.actualStart,end:pending&&Number.isFinite(end)?PDGAPlayTimes.localClock(end,data.event.TimeZone):g.calculationEnd,minutes:(g.finished||g.pendingSubmission)&&Number.isFinite(start)&&Number.isFinite(end)&&end>=start?activeDuration(start,end,course.delays)/60000:null,waitCaused:waits.get(g.key),finished:g.finished,pending:g.pendingSubmission};
      });
    });
  }
  // Card-minutes inferred from original score entries, never correction times.
  // Two queued cards waiting ten minutes contribute twenty card-minutes.
  function holeCapacity(course,label){const value=Number(course.playingGroups?.[label]);return Number.isInteger(value)&&value>=1&&value<=4?value:1;}
  function observedPlaying(group,label,at){const start=group.observedPlayStarts?.[label];return Number.isFinite(start)&&start<=at;}
  function playingCards(active,course,label,at){const playing=new Set(active.slice(0,holeCapacity(course,label)));for(const interval of active){const group=interval.g||interval;if(observedPlaying(group,label,at))playing.add(interval);}return playing;}
  function observeThrowPlay(data,previous,at=Date.now()){
    const old=new Map((previous?.model?.courses||[]).flatMap(c=>c.groups.map(g=>[c.key+':'+g.key,g])));
    for(const c of data.model.courses)for(const g of c.groups){g.observedPlayStarts={...(old.get(c.key+':'+g.key)?.observedPlayStarts||{}),...(g.observedPlayStarts||{})};if(g.throwProgress&&g.hole&&!g.finished&&!g.waiting&&!g.pendingSubmission&&!g.historyPositionUnknown&&!Number.isFinite(g.observedPlayStarts[g.hole]))g.observedPlayStarts[g.hole]=at;}
    return data;
  }
  function combinedWaiting(course,event,now=Date.now(),holeTotals=null){
    const totals=new Map(course.groups.map(g=>[g.key,null]));
    const byHole=new Map();for(const hole of course.holes){const intervals=[];
      for(const g of course.groups){const players=g.players.filter(p=>!p.inactive&&!p.historyTimingUnavailable),times=label=>players.map(p=>p.holeFinishes?.[label]).filter(t=>Number.isFinite(t)&&t>0),ends=times(hole.label),index=course.holes.findIndex(h=>h.label===hole.label),previous=course.holes[(index+course.holes.length-1)%course.holes.length].label,arrivals=times(previous),isStart=g.start===hole.label;
        const start=isStart?wallClockEpoch(g.calculationStart??g.actualStart,event.TimeZone):arrivals.length?Math.min(...arrivals):null,end=ends.length?Math.min(...ends):now;
        if(!Number.isFinite(start)||start>=now||end<=start||(!ends.length&&!players.some(p=>Object.values(p.holeFinishes||{}).some(t=>Number.isFinite(t)&&t<=now))))continue;
        intervals.push({g,start,end:Math.min(end,now)});totals.set(g.key,totals.get(g.key)??0);
      }
      byHole.set(hole.label,intervals);
    }
    for(let h=0;h<course.holes.length;h++){const hole=course.holes[h],intervals=byHole.get(hole.label),next=course.holes[h+1]||(course.shotgun?course.holes[0]:null),ahead=next?byHole.get(next.label)||[]:[];
      const marks=[...new Set([...intervals,...ahead].flatMap(v=>[v.start,v.end,...Object.entries(v.g.observedPlayStarts||{}).filter(([label,t])=>label===hole.label&&t>v.start&&t<v.end).map(([,t])=>t)]))].sort((a,b)=>a-b);
      for(let i=1;i<marks.length;i++){const start=marks[i-1],end=marks[i],active=intervals.filter(v=>v.start<=start&&v.end>=end).sort((a,b)=>(!course.shotgun&&a.g.tee&&b.g.tee?a.g.tee.localeCompare(b.g.tee):0)||a.start-b.start||a.g.key.localeCompare(b.g.key));const playing=playingCards(active,course,hole.label,start),queued=active.filter(v=>!playing.has(v));if(queued.length&&!ahead.some(v=>v.g.key!==active[0].g.key&&v.start<end&&v.end>start)){const front=active[0].g.key;const minutes=activeDuration(start,end,course.delays)/60000*queued.length;totals.set(front,(totals.get(front)||0)+minutes);if(holeTotals){if(!holeTotals.has(hole.label))holeTotals.set(hole.label,new Map());const subtotal=holeTotals.get(hole.label);subtotal.set(front,(subtotal.get(front)||0)+minutes);}}}
    }return totals;
  }
  function courseAnalysis(course,event,now=Date.now(),layoutId=''){
    const layouts=new Map(course.layouts),selected=layoutId?layouts.get(layoutId):null,match=p=>!layoutId||(p.layoutId?String(p.layoutId)===layoutId:p.layout===selected?.name),rows=new Map((selected?selected.holes:course.holes).map(h=>[h.label,{label:h.label,play:[],wait:[],scores:[],pars:[],distances:[],caused:0,intervals:[]} ])),groups=new Map();
    for(const g of course.groups){const players=g.players.filter(p=>!p.inactive&&!p.historyTimingUnavailable),subset=players.filter(match);if(!subset.length)continue;const record={group:g,waiting:0,played:0,elapsed:null},start=wallClockEpoch(g.calculationStart??g.actualStart,event.TimeZone),end=wallClockEpoch(g.calculationEnd,event.TimeZone);if(Number.isFinite(start)&&start<=now)record.elapsed=activeDuration(start,Math.min(Number.isFinite(end)?end:now,now),course.delays)/60000;groups.set(g.key,record);
      for(const [label,row]of rows){const usable=subset.filter(p=>(p.holes||[]).some(h=>h.label===label));if(!usable.length)continue;const all=players.filter(p=>(p.holes||[]).some(h=>h.label===label)),times=all.map(p=>p.holeFinishes?.[label]).filter(t=>Number.isFinite(t)&&t<=now),finished=times.length?Math.min(...times):null,arrivals=[];
        for(const p of all){const index=p.holes.findIndex(h=>h.label===label),previous=p.holes[(index+p.holes.length-1)%p.holes.length].label,t=label===g.start?start:p.holeFinishes?.[previous];if(Number.isFinite(t)&&t<=now)arrivals.push(t);}
        if(arrivals.length&&players.some(p=>Object.values(p.holeFinishes||{}).some(t=>Number.isFinite(t)&&t<=now))){const arrival=Math.min(...arrivals);if((finished??now)>arrival)row.intervals.push({g,start:arrival,end:finished??now,completed:finished!==null,play:0,wait:0});}
        for(const p of usable){const t=p.holeFinishes?.[label],score=p.holeScores?.[label];if(Number.isFinite(t)&&t<=now&&Number.isFinite(score)&&score>0&&score<888)row.scores.push(score);}
      }
    }
    // Use the complete course queue even when displaying a single layout.
    if(layoutId){const full=courseAnalysis(course,event,now);for(const [label,row]of rows){const source=full.holes.find(h=>h.label===label);const ids=new Set([...groups.keys()]);row.intervals=(source?._intervals||[]).filter(v=>ids.has(v.g.key));}}
    else for(const row of rows.values()){const marks=[...new Set(row.intervals.flatMap(v=>[v.start,v.end,...Object.entries(v.g.observedPlayStarts||{}).filter(([label,t])=>label===row.label&&t>v.start&&t<v.end).map(([,t])=>t)]))].sort((a,b)=>a-b);for(let i=1;i<marks.length;i++){const a=marks[i-1],b=marks[i],active=row.intervals.filter(v=>v.start<=a&&v.end>=b).sort((x,y)=>(!course.shotgun&&x.g.tee&&y.g.tee?x.g.tee.localeCompare(y.g.tee):0)||x.start-y.start||x.g.key.localeCompare(y.g.key));const playing=playingCards(active,course,row.label,a);active.forEach(v=>{if(playing.has(v))v.play+=activeDuration(a,b,course.delays)/60000;else v.wait+=activeDuration(a,b,course.delays)/60000;});}}
    const holeCaused=new Map(),caused=combinedWaiting(course,event,now,holeCaused);
    for(const [label,row]of rows){row.caused=row.intervals.length?[...(holeCaused.get(label)||new Map())].filter(([key])=>groups.has(key)).reduce((sum,[,minutes])=>sum+minutes,0):null;for(const interval of row.intervals){const rec=groups.get(interval.g.key);if(rec){rec.known=true;rec.waiting+=interval.wait;}if(interval.completed){row.play.push(interval.play);row.wait.push(interval.wait);if(rec)rec.played++;}}
      const variants=[...layouts.entries()].filter(([id])=>!layoutId||id===layoutId).map(([,l])=>l.holes.find(h=>h.label===label)).filter(Boolean);row.pars=[...new Set(variants.map(h=>h.par))];row.distances=[...new Set(variants.filter(h=>h.length>0).map(h=>Math.round(h.length*(/^(?:m|meters?|metres?)$/i.test(h.units)?3.280839895:1))))];}
    const mean=a=>a.length?a.reduce((x,y)=>x+y,0)/a.length:null;
    return {groups:[...groups.values()].map(r=>({...r,waiting:r.known?r.waiting:null,caused:caused.get(r.group.key)})),holes:[...rows.values()].map(r=>({...r,playMinutes:mean(r.play),waitMinutes:mean(r.wait),averageScore:mean(r.scores),samples:r.play.length,waitTotal:r.intervals.reduce((sum,v)=>sum+v.wait,0),_intervals:r.intervals})),layoutId};
  }
  function analysisMinutes(value){return Number.isFinite(value)?(value<1&&value>0?'<1':String(Math.round(value)))+' min':'—';}
  function averageGroupWait(analysis){const groups=analysis.groups.filter(g=>Number.isFinite(g.waiting)&&g.waiting>=0&&Number.isFinite(g.elapsed)&&g.elapsed>0),waiting=groups.reduce((sum,g)=>sum+g.waiting,0),elapsed=groups.reduce((sum,g)=>sum+g.elapsed,0);return {minutes:groups.length?waiting/groups.length:null,percent:elapsed>0?waiting/elapsed*100:null,groups:groups.length};}
  function topWaitHoles(holes){return holes.filter(h=>Number.isFinite(h.caused)&&h.caused>15).sort((a,b)=>b.caused-a.caused).slice(0,3);}
  function qualifiesWaitHighlight(group,minutes){const completed=Math.max(1,...group.players.filter(p=>!p.inactive).map(p=>Number(p.done)||0));return Number.isFinite(minutes)&&minutes>=completed;}
  function waitingTotalText(minutes){return !Number.isFinite(minutes)?'Unavailable':minutes<1?(minutes>0?'<1 card-minute':'0 card-minutes'):Math.floor(minutes)+(Math.floor(minutes)===1?' card-minute':' card-minutes');}
  function statusGroups(groups,kind){return groups.filter(g=>kind==='pending'?g.pendingSubmission:kind==='finished'?g.finished:kind==='on-course'?!g.finished&&!g.waiting&&!g.pendingSubmission&&!g.historyPositionUnknown:g.waiting).sort((a,b)=>kind==='finished'?(a.calculationEnd??-Infinity)-(b.calculationEnd??-Infinity)||a.key.localeCompare(b.key):String(a.tee||'').localeCompare(String(b.tee||''))||a.key.localeCompare(b.key));}
  function start(api,options={}){
    const pageAddress=()=>options.address||location.href;let historyDragCleanup=null;
    function installFonts(doc){
      if(doc.querySelector('[data-pdga-traffic-fonts]'))return;
      const base=api.runtime?.getURL?.('fonts/')||new URL('../../chrome-extension/fonts/',document.baseURI).href;
      const fontStyle=doc.createElement('style');fontStyle.dataset.pdgaTrafficFonts='';
      fontStyle.textContent=`@font-face{font-family:"Montserrat";src:url("${base}Montserrat-Variable.ttf") format("truetype");font-weight:100 900;font-style:normal;font-display:swap}@font-face{font-family:"Source Sans 3";src:url("${base}SourceSans3-Variable.ttf") format("truetype");font-weight:200 900;font-style:normal;font-display:swap}@font-face{font-family:"Course Traffic Symbols";src:url("${base}CourseTrafficSymbols.ttf") format("truetype");font-weight:700;font-style:normal;font-display:swap}`;
      (doc.head||doc.documentElement).append(fontStyle);
    }
    installFonts(document);
    const host=document.createElement('div');host.dataset.pdgaCourseTracker='';document.documentElement.append(host);const root=host.attachShadow({mode:'open'});
    const style=document.createElement('style');style.textContent=`:host{position:fixed;right:18px;bottom:18px;z-index:2147483647!important;font:13px "Source Sans 3",sans-serif;color:#17314f}*{box-sizing:border-box}button,select{font:inherit;color:inherit;border:1px solid #aabbd0;border-radius:5px;background:white;padding:3px 7px;cursor:pointer}button:hover{background:#edf3fa}article{width:min(620px,calc(100vw - 24px));background:white;border:1px solid #9bacc1;border-radius:9px;box-shadow:0 4px 22px #0003;overflow:hidden;resize:none;position:relative;display:flex;flex-direction:column;min-width:min(320px,calc(100vw - 24px));min-height:120px;max-width:calc(100vw - 24px);max-height:calc(100vh - 24px)}header{display:flex;flex-wrap:wrap;flex-shrink:0;gap:4px;align-items:center;padding:5px 8px;background:#edf3fa;cursor:move;touch-action:none}header strong{flex:1;min-width:44px}article[data-user-sized] main{max-height:none}main{flex:1;min-height:0;max-height:min(65vh,650px);overflow:auto;padding:4px}section{border-top:1px solid #dae2ec;padding:4px 0;position:relative}h3{font-size:14px;margin:0;display:flex;align-items:center;gap:8px}h3 span{flex:1}small{display:block;line-height:1.45;color:#5c6d80;margin:2px 0}svg{width:100%;display:block;overflow:visible}.tip{pointer-events:none;position:fixed;width:max-content;max-width:min(420px,calc(100vw - 16px));box-shadow:0 4px 18px #0004;border:1px solid #8c9eb5;z-index:5;max-height:230px;overflow:auto;white-space:pre-line;background:#17314f;color:white;padding:9px;border-radius:5px;line-height:1.5}.tip:empty{display:none}circle{cursor:pointer;stroke:white;stroke-width:1.5}circle:focus{outline:none;stroke:#142d51;stroke-width:3}.error{color:#a12820}footer{flex-shrink:0;font-size:11px;padding:4px 8px;background:#f5f7fa}text{font:11px "Source Sans 3",sans-serif;fill:#17314f}`;style.textContent+='[data-clickable]:hover,[data-clickable]:focus-visible{outline:2px solid #5a9ee8;outline-offset:2px;cursor:pointer!important;border-radius:4px}svg [data-clickable]:hover,svg [data-clickable]:focus-visible{filter:brightness(1.12) drop-shadow(0 0 2px #fff)}button:hover,select:hover,label:has(input):hover{outline:2px solid #5a9ee8;outline-offset:1px}';style.textContent+='svg [data-hole-clickable]:hover,svg [data-hole-clickable]:focus-visible{outline:none;filter:none}';style.textContent+='.player-search-match{outline:3px solid #f5b800!important;outline-offset:3px;border-radius:5px}';style.textContent+='main>section{width:var(--course-map-width,620px);max-width:none}';root.append(style);
    style.textContent+=`.tip{white-space:normal;padding:12px;min-width:265px;max-height:min(420px,calc(100vh - 16px));border-radius:9px;background:#1c304b;line-height:1.45}.tip-heading{font-size:14px;font-weight:700;padding-right:16px;margin-bottom:7px}.tip-layout{color:#c6d8eb;font-size:12px;margin:4px 0 8px}.tip-metrics{display:grid;gap:5px;margin:8px 0;padding:8px 0;border-top:1px solid #ffffff26;border-bottom:1px solid #ffffff26}.tip-metric{display:flex;justify-content:space-between;gap:16px;font-size:12px}.tip-metric>span{color:#bfd0e3}.tip-metric>strong{text-align:right;font-variant-numeric:tabular-nums}.tip-players{display:grid;gap:3px;margin-top:8px}.tip-player{display:flex;align-items:baseline;gap:8px;padding:4px 6px;background:#ffffff08;border-radius:4px}.tip-player>span{flex:1}.tip-score{margin-left:auto;min-width:25px;text-align:right;font-variant-numeric:tabular-nums;color:#deedff}.tip a{color:#afd8ff;text-decoration:underline}.tip-note{font-size:12px;color:#d3dfed}`;
    style.textContent+=`:host{--ab:#fff;--ai:#17314f;--am:#5c6d80;--al:#dce4ef;--as:#f1f5fa}.analysis-card{background:var(--ab);color:var(--ai);width:min(750px,calc(100vw - 24px));max-width:calc(100vw - 24px);max-height:min(78vh,750px);padding:16px;border-radius:12px;border:1px solid var(--al);box-shadow:0 12px 50px #0004;white-space:normal}.analysis-card .tip-heading{font-size:16px;padding-right:28px}.analysis-tabs{display:flex;gap:5px;flex-wrap:wrap;margin:12px 0}.analysis-tabs button{font-size:11px;padding:5px 9px;background:var(--as);color:var(--ai)}.analysis-tabs button[aria-selected=true]{background:#17314f;color:#fff}.analysis-scroll{overflow:auto;margin-top:10px}.analysis-table{border-collapse:collapse;width:100%;font-size:12px;white-space:nowrap}.analysis-table th{text-align:left;color:var(--am);font-size:10px;text-transform:uppercase;letter-spacing:.04em;background:var(--as);position:sticky;top:0}.analysis-table td,.analysis-table th{padding:9px 8px;border-bottom:1px solid var(--al)}.analysis-summary{display:flex;gap:8px;margin:12px 0;flex-wrap:wrap}.analysis-summary>div{background:var(--as);border-radius:8px;padding:9px 12px;flex:1}.analysis-summary strong{display:block;font-size:19px}.analysis-summary span,.analysis-note{font-size:11px;line-height:1.5;color:var(--am)}.analysis-card h4{margin:18px 0 8px}:host([data-dark]){color-scheme:dark;--ab:#172436;--ai:#e5edf7;--am:#aabbd0;--al:#36475c;--as:#223349}:host([data-dark]) article{background:#172436;color:#e5edf7;border-color:#425670}:host([data-dark]) header{background:#223349}:host([data-dark]) button,:host([data-dark]) select{background:#223349;color:#e5edf7;border-color:#526780}:host([data-dark]) section{border-color:#36475c}:host([data-dark]) h3,:host([data-dark]) footer,:host([data-dark]) small{color:#bdcce0!important}:host([data-dark]) [data-history-controls]{background:#223349!important;color:#e5edf7!important}:host([data-dark]) svg text{fill:#d5e1f0}:host([data-dark]) .analysis-tabs button[aria-selected=true]{background:#b7d4ff;color:#10213a}`;
    style.textContent+=`:host([data-dark]) header svg path,:host([data-dark]) header svg rect{stroke:#d5e1f0!important}:host([data-dark]) header svg ellipse{fill:#d5e1f0!important}:host([data-dark]) [data-status-count] text{fill:#d5e1f0!important}:host([data-dark]) [data-average-play-time] rect{fill:#223349;stroke:#526780}:host([data-dark]) [data-average-play-time] text{fill:#d5e1f0!important}`;
    style.textContent+=`span[data-average-play-time],span[data-average-wait],span[data-average-group-wait]{display:inline-flex;align-items:center;min-height:24px;padding:3px 8px;border:1px solid var(--al);border-radius:5px;background:var(--as);color:var(--ai)!important;box-shadow:0 1px 1px #00000008;transition:background .15s,border-color .15s}span[data-average-play-time]:hover,span[data-average-wait]:hover,span[data-average-group-wait]:hover{background:var(--ab);border-color:#8da5c1}span[data-average-play-time]:focus-visible,span[data-average-wait]:focus-visible,span[data-average-group-wait]:focus-visible{outline:2px solid #6e9bd0;outline-offset:2px}[data-average-play-time] rect{pointer-events:all}[data-average-play-time]:hover rect{stroke:#8da5c1;stroke-width:1.5}[data-average-play-time]:focus-visible{outline:2px solid #6e9bd0;outline-offset:2px}`;
    style.textContent+=`:host([data-dark]) footer{background:#223349;border-top:1px solid #425670;color:#e5edf7!important}:host([data-dark]) footer label,:host([data-dark]) footer>span{color:#e5edf7!important}:host([data-dark]) footer input[type=checkbox]{accent-color:#a7ccff;color-scheme:dark}`;
    if(options.popup)style.textContent+=`:host{inset:0!important}article{width:100vw!important;height:100vh!important;max-width:none;max-height:none;min-width:0;min-height:0;border:0;border-radius:0;box-shadow:none}main{max-height:none}header{cursor:default}`;
    let autoRoundPending=true;
    let embedded=false,embeddedTab,embeddedGap,embeddedMount,nativeMain,nativeMainHidden,previousTab,hostPosition,floatingOpened,floatingSize;const infoRenderers=new Map();const coursePlayback=new Map(),courseHistoryNodes=new Map(),courseReplayCache=new Map(),courseAnalysisCache=new Map();let playbackDrawTimer=null,mapWidth=620;
    style.textContent+=`header strong,[data-event-name]{font-family:"Montserrat",sans-serif!important;font-weight:800!important}h3,.tip-heading,.analysis-card h4{font-family:"Montserrat",sans-serif;font-weight:700}.tip-heading{padding-right:52px!important}`;
    let settings={},opened=options.popup===true,stopped=false,busy=false,event='',data=null,round=options.round||'',timer,abort,hidden=new Set(),savedAt=0,nextReadAt=0,cooldownUntil=0,progress='',readFraction=0,pinned=new Map(),favorites=new Set(),assignmentCache=[],scaleByPar=true,scaleByDistance=false,wrapLinear=true,splitByLayout=false,accessibleColors=false,colorScheme='stoplight',groupTimeWarnings=true,holeWaitWarnings=true,showHoleTimes=false,dotMode='none',highlightTopWaits=false,darkMode=false,rosterEvidence=[],statusInfo=null,panelSize={},sizeObserver,clockUpdates=[],historyStore={entries:[]},historyAt=null,historyExpanded=false,historyPlaying=false,historyDragging=false,historyDragBounds=null,historySpeed=3,cropLongPauses=true,eventFeed=null,lightweightEvent='',reloadVisible=false,fitRoundPending=false,fittedHistoryExpanded=false;let holeCapacities={};const configuredCourse=c=>({...c,delays:detectDelays(data?.model?.courses.find(source=>source.key===(c.sourceCourseKey||c.key))||c),playingGroups:Object.fromEntries(c.holes.map(h=>[h.label,holeCapacities[JSON.stringify([event,round,c.key,h.label])]||1]))});const playbackAxis=(bounds=masterBounds())=>historyAxis(bounds,cropLongPauses?(bounds.cuts||historyCuts(visibleCourses(),data.event,bounds)):[]);const standingsCache=new Map(),standingsPending=new Map();
    const reader=PDGAPlayTimes.createReader({minimumInterval:1500,...(options.fetchPage?{fetchPage:options.fetchPage}:{})});
    const make=(tag,text,parent)=>{const n=document.createElement(tag);if(text)n.textContent=text;parent?.append(n);return n;};
    const button=(text,parent,fn)=>{const b=make('button',text,parent);b.type='button';b.onclick=fn;return b;};
    function waitingHelp(parent){
      const help=button('?',parent,()=>{const existing=parent.querySelector('[data-waiting-explanation]');if(existing){existing.remove();help.setAttribute('aria-expanded','false');return;}const text=make('span','Wait caused is estimated card-minutes: time each following card waited while this group was playing, counted only while the next hole was clear. Two cards waiting 10 minutes count as 20 card-minutes. Time blocked by a group on the next hole is excluded. History stops at the selected time. Original score-entry timestamps are used; missing or delayed scoring can affect estimates.',parent);text.dataset.waitingExplanation='';text.style.cssText='display:block;white-space:normal;font:11px/1.4 "Source Sans 3",sans-serif;color:#d3dfed;margin-top:5px;max-width:320px';help.setAttribute('aria-expanded','true');});
      help.dataset.waitingHelp='';help.setAttribute('aria-label','How wait caused is calculated');help.setAttribute('aria-expanded','false');help.style.cssText='display:inline-flex;align-items:center;justify-content:center;width:15px;height:15px;padding:0;margin-left:4px;border-radius:50%;font:700 10px "Source Sans 3",sans-serif;background:#dce8f5;color:#17314f;pointer-events:auto;vertical-align:middle';
    }
    const persist=()=>api.storage.local.set({courseTrackerFavorites:{event,favorites:[...favorites]},[embedded?'courseTrackerEmbeddedView':options.popup?'courseTrackerPopupView':'courseTrackerView']:{event,opened,hidden:[...hidden],pinned:[...pinned],favorites:[...favorites],round,historyAt,historyExpanded,historySpeed,left:host.style.left,top:host.style.top,width:panelSize.width,height:panelSize.height}}).catch(()=>{});
    const rateLimited=error=>/HTTP 429/.test(error.message);
    async function request(url){if(options.publicOnly&&new URL(url).pathname.startsWith('/apps/tournament/manager/'))throw Error('Tournament Manager verification requires the extension.');return reader(url,abort.signal,message=>{progress=message.replace(/Tournament Manager/g,'PDGA');nextReadAt=cooldownUntil=Date.now()+120000;api.storage.local.set({courseTrackerCooldown:cooldownUntil}).catch(()=>{});draw();});}
    async function json(path){const response=await request('https://www.pdga.com'+path);return JSON.parse(response.html);}
    async function ensureGroupPlaces(group){
      if(!api.runtime?.id||historyAt!==null||Date.now()<cooldownUntil)return false;
      const requestedEvent=event,requestedRound=round;let changed=false;
      for(const division of new Set(group.players.map(p=>p.division).filter(v=>/^[A-Z0-9]+$/.test(v)))){
        const key=requestedEvent+':'+requestedRound+':'+division;let cached=standingsCache.get(key);
        if(!cached||Date.now()-cached.at>=60000){if(!standingsPending.has(key)){const controller=new AbortController(),task=reader('https://www.pdga.com/apps/tournament/live-api/live_results_fetch_round?TournID='+requestedEvent+'&Division='+encodeURIComponent(division)+'&Round='+requestedRound,controller.signal).then(response=>({at:Date.now(),places:runningPlaces(JSON.parse(response.html),division,requestedRound)})).then(result=>{standingsCache.set(key,result);return result;}).catch(error=>{if(rateLimited(error))cooldownUntil=Math.max(cooldownUntil,Date.now()+120000);standingsCache.set(key,{at:Date.now(),places:new Map()});throw error;}).finally(()=>standingsPending.delete(key));standingsPending.set(key,task);}cached=await standingsPending.get(key);}
        if(stopped||event!==requestedEvent||round!==requestedRound)return false;
        for(const player of [...(data?.model?.courses.flatMap(c=>c.groups.flatMap(g=>g.players))||[]),...group.players]){const value=cached.places.get(String(player.resultId));if(value&&(player.place!==value.place||player.tied!==value.tied)){Object.assign(player,value);changed=true;}}
      }return changed;
    }
    let trackProjection=null,recordProjection=null;
    function displayData(){if(!data?.model)return data;if(trackProjection?.source===data&&trackProjection.split===splitByLayout)return trackProjection.value;const value={...data,model:{...data.model,courses:layoutTracks(data.model.courses,splitByLayout)}};trackProjection={source:data,split:splitByLayout,value};return value;}
    function displayRecord(record){if(!splitByLayout||!record?.template?.model)return record;if(recordProjection?.source===record&&recordProjection.data===data)return recordProjection.value;const courses=layoutTracks(record.template.model.courses,true),value={...record,template:{...record.template,model:{...record.template.model,courses}},snapshots:record.snapshots.map(snapshot=>({...snapshot,groups:snapshot.groups.flatMap(row=>courses.filter(c=>(c.sourceCourseKey||c.key)===row[0]).flatMap(c=>{const group=c.groups.find(g=>g.key===row[1]);if(!group)return [];const ids=new Set(group.players.map(p=>String(p.resultId||p.name))),players=row[2].players.filter(p=>ids.has(String(p[0])));return players.length?[[c.key,row[1],{...row[2],players}]]:[];}))}))};recordProjection={source:record,data,value};return value;}
    function sourceHidden(course){return hidden.has(course.key)||splitByLayout&&layoutTracks([course],true).every(track=>hidden.has(track.key));}
    function visibleCourses(){return displayData()?.model?.courses.filter(course=>!hidden.has(course.key))||[];}
    let masterCache;
    function masterContext(){
      const record=displayRecord(historyStore.entries.find(h=>h.event===event&&h.round===round)),key=splitByLayout+'|'+[...hidden].sort().join('|');
      if(masterCache?.source===data&&masterCache.record===record&&masterCache.key===key)return masterCache;
      const courses=visibleCourses(),keys=new Set(courses.map(course=>course.key)),current={...data,model:{...data.model,courses}},scoped=record?{...record,template:record.template?{...record.template,model:{...record.template.model,courses:record.template.model.courses.filter(course=>keys.has(course.key))}}:record.template,snapshots:record.snapshots.map(s=>({...s,groups:s.groups.filter(g=>keys.has(g[0]))}))}:null;
      return masterCache={source:data,record,key,current,scoped};
    }
    function masterBounds(){const m=masterContext();return historyBounds(m.current,m.scoped);}
    function applyMasterTime(){for(const course of visibleCourses()){const r=courseReplay(course);r.state.at=historyAt;r.state.playing=false;if(historyAt!==null)r.state.expanded=true;}}
    function detachMaster(){historyAt=null;historyPlaying=false;}
    function selectSingleCourse(replay){historyAt=replay.state.at;historyExpanded=replay.state.expanded;historyPlaying=replay.state.playing;replay.state.playing=false;}
    function drawHistory(){
      let box=root.querySelector('[data-history-controls]');if(!opened||!data?.model?.courses.length||!visibleCourses().length||embedded&&visibleCourses().length===1){if(box)box.hidden=true;return;}
      if(!box){box=make('div','',root);box.dataset.historyControls='';box.style.cssText='position:absolute;bottom:24px;left:6px;right:6px;z-index:3;background:#f5f7fa;border:1px solid #c6d2df;border-radius:5px;padding:4px 7px;font:11px "Source Sans 3",sans-serif;color:#17314f';
        const summary=button('History',box,()=>{box.open=!historyExpanded;box.ontoggle();});summary.dataset.masterHistoryToggle='';summary.style.cssText='cursor:pointer;border:0;background:transparent;padding:0;font:inherit;color:inherit';const body=make('div','',box);body.dataset.masterHistoryBody='';const warning=make('div','',body);warning.dataset.historyWarning='';warning.style.cssText='margin-top:4px;padding:4px 6px;background:#fff6d8;color:#725000;border-radius:3px;font:11px "Source Sans 3",sans-serif';const row=make('div','',body);row.style.cssText='display:flex;align-items:center;gap:6px;margin-top:5px';
        const play=button('Play',row,()=>{historyPlaying=!historyPlaying;if(historyPlaying&&historyAt===null)historyAt=masterBounds().start;applyMasterTime();draw();});play.dataset.historyPlay='';
        const speeds=Array.from({length:15},(_,i)=>i+1),changeSpeed=value=>{historySpeed=value;persist();drawHistory();};
        const slower=button('−',row,()=>changeSpeed(Math.max(1,historySpeed-1)));slower.setAttribute('aria-label','Slow down history playback');slower.title='Slow down';slower.dataset.historySlower='';
        const speed=make('select','',row);speed.dataset.historySpeed='';speed.setAttribute('aria-label','History playback speed');speed.title='Round minutes replayed per real second';speed.style.cssText='font:11px "Source Sans 3",sans-serif;padding:2px';for(const value of speeds){const option=make('option',value+' min/s',speed);option.value=String(value);}speed.onchange=()=>changeSpeed(Number(speed.value));
        const faster=button('+',row,()=>changeSpeed(Math.min(15,historySpeed+1)));faster.setAttribute('aria-label','Fast-forward history playback');faster.title='Fast-forward';faster.dataset.historyFaster='';
        const sliderTrack=make('div','',row);sliderTrack.dataset.historyTrack='';sliderTrack.style.cssText='flex:1;min-width:30px;position:relative;display:flex;align-items:center;height:24px';const slider=make('input','',sliderTrack);slider.type='range';slider.step='1000';slider.setAttribute('aria-label','Round history time');slider.style.cssText='flex:1;min-width:30px;margin:0';slider.oninput=()=>{historyPlaying=false;const time=slider.timeline.toTime(Number(slider.value));historyAt=time>=slider.timeline.end&&!masterBounds().complete?null:time;applyMasterTime();pinned.clear();draw();};slider.onchange=()=>persist();
        slider.style.touchAction='none';slider.onpointerdown=e=>{
          if(e.button!==0)return;e.preventDefault();historyDragCleanup?.();historyDragging=true;historyPlaying=false;historyDragBounds={start:slider.timeline.start,end:slider.timeline.end,cuts:slider.timeline.cuts};
          const rect=slider.getBoundingClientRect(),min=Number(slider.min),max=Number(slider.max),pointer=e.pointerId;
          const move=v=>{if(v.pointerId!==pointer)return;v.preventDefault();const fraction=Math.max(0,Math.min(1,(v.clientX-rect.left-8)/Math.max(1,rect.width-16)));slider.value=String(min+fraction*(max-min));slider.oninput();};
          const cleanup=()=>{window.removeEventListener('pointermove',move,true);window.removeEventListener('pointerup',finish,true);window.removeEventListener('pointercancel',cancel,true);historyDragging=false;historyDragBounds=null;historyDragCleanup=null;};
          const finish=v=>{if(v.pointerId!==pointer)return;move(v);cleanup();persist();drawHistory();};const cancel=()=>{cleanup();persist();drawHistory();};historyDragCleanup=cleanup;
          window.addEventListener('pointermove',move,true);window.addEventListener('pointerup',finish,true);window.addEventListener('pointercancel',cancel,true);move(e);
        };
        slider.onpointerup=slider.onpointercancel=()=>{historyDragCleanup?.();historyDragging=false;historyDragBounds=null;box.querySelector('[data-history-marker-time]').hidden=true;persist();};        const bubble=make('output','',body);bubble.dataset.historyMarkerTime='';bubble.hidden=true;bubble.style.cssText='position:absolute;pointer-events:none;white-space:nowrap;background:#17314f;color:white;border-radius:4px;padding:3px 6px;font:11px "Source Sans 3",sans-serif;transform:translateX(-50%);z-index:5';
        const ticks=make('div','',body);ticks.style.cssText='display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:3px;font:10px "Source Sans 3",sans-serif;color:#5c6d80';make('span','',ticks).dataset.historyStart='';
        const steps=make('div','',ticks);steps.style.cssText='display:flex;gap:5px';
        const step=direction=>{const record=historyStore.entries.find(h=>h.event===event&&h.round===round),bounds=masterBounds(),axis=playbackAxis(bounds),next=axis.toTime(axis.toOffset(historyAt??bounds.end)+direction*historySpeed*60000);historyPlaying=false;historyDragging=false;historyDragBounds=null;historyAt=next>=bounds.end&&!bounds.complete?null:next;applyMasterTime();pinned.clear();persist();draw();};
        const back=button('',steps,()=>step(-1));back.dataset.historyStepBack='';back.setAttribute('aria-label','Step backward in history');
        const forward=button('',steps,()=>step(1));forward.dataset.historyStepForward='';forward.setAttribute('aria-label','Step forward in history');
        make('span','',ticks).dataset.historyEnd='';
        const cropLabel=make('label','',steps);cropLabel.style.cssText='display:inline-flex;align-items:center;gap:3px;white-space:nowrap';const crop=make('input','',cropLabel);crop.type='checkbox';crop.setAttribute('aria-label','Crop long pauses');cropLabel.append(document.createTextNode('Crop long pauses'));cropLabel.title='Skip estimated pauses of at least 45 minutes, unless another displayed course is playing. Uncheck to inspect the paused period.';crop.onchange=()=>{cropLongPauses=crop.checked;historyPlaying=false;api.storage.local.set({courseTrackerCropDelays:cropLongPauses}).catch(()=>{});draw();};
        const live=button('Live',row,()=>{historyAt=null;historyPlaying=false;applyMasterTime();pinned.clear();persist();draw();});live.dataset.historyLive='';const label=make('div','',body);label.dataset.historyLabel='';label.style.cssText='margin-top:5px;color:#5c6d80';
        box.ontoggle=()=>{if(historyExpanded!==box.open){historyExpanded=box.open;if(!historyExpanded){historyAt=null;historyPlaying=false;historyDragging=false;historyDragBounds=null;pinned.clear();}applyMasterTime();persist();draw();}};
      }
      box.hidden=false;box.open=historyExpanded;box.querySelector('[data-master-history-body]').hidden=!historyExpanded;const masterToggle=box.querySelector('[data-master-history-toggle]');masterToggle.textContent=(historyExpanded?'▾ ':'▸ ')+(visibleCourses().length>1?'Master history':'History');masterToggle.setAttribute('aria-expanded',String(historyExpanded));const historyWarning=box.querySelector('[data-history-warning]');historyWarning.hidden=!data.event.CurrentProgressOnly;historyWarning.textContent='Earlier history unavailable: this feed has no original hole timestamps. Only locally recorded observations can be replayed.';const record=historyStore.entries.find(h=>h.event===event&&h.round===round),bounds=historyDragBounds||masterBounds(),slider=box.querySelector('input[type=range]'),axis=playbackAxis(bounds);slider.timeline=axis;slider.min=String(bounds.start);slider.max=String(Math.max(axis.max,bounds.start+1000));slider.value=String(axis.toOffset(historyAt??bounds.end));box.querySelector('[aria-label="Crop long pauses"]').checked=cropLongPauses;
      const format=value=>new Intl.DateTimeFormat('en-US',{timeZone:data.event.TimeZone||'UTC',hour:'numeric',minute:'2-digit',second:'2-digit'}).format(new Date(value));
      box.querySelector('[data-history-start]').textContent=format(bounds.start);box.querySelector('[data-history-end]').textContent=format(bounds.end);slider.setAttribute('aria-valuetext',format(axis.toTime(Number(slider.value))));
      const track=box.querySelector('[data-history-track]');for(const old of track.querySelectorAll('[data-delay-marker],[data-delay-band]'))old.remove();
      const fractionAt=t=>(axis.toOffset(t)-bounds.start)/Math.max(1,axis.max-bounds.start),markerAt=(start,end,title,cropped=false)=>{const fraction=fractionAt(start),finish=fractionAt(end);if(!cropped&&finish>fraction){const band=make('span','',track);band.dataset.delayBand='';band.style.cssText='position:absolute;pointer-events:none;top:10px;height:4px;border-radius:3px;background:#d49a2c88;left:calc(8px + '+fraction*100+'% - '+fraction*16+'px);width:calc('+(finish-fraction)*100+'% - '+(finish-fraction)*16+'px)';}const marker=button(cropped?'✂':'',track,()=>{if(cropped){cropLongPauses=false;api.storage.local.set({courseTrackerCropDelays:false}).catch(()=>{});}historyAt=Math.max(bounds.start,Math.min(bounds.end,start));historyPlaying=false;applyMasterTime();pinned.clear();persist();draw();});marker.dataset.delayMarker='';if(cropped)marker.dataset.historyCut='';marker.style.cssText='position:absolute;z-index:2;top:'+(cropped?'-3':'0')+'px;width:'+(cropped?'18':'9')+'px;height:'+(cropped?'17':'9')+'px;padding:0;border-radius:'+(cropped?'3px':'50%')+';border:1px solid '+(cropped?'#aabbd0':'#805800')+';background:'+(cropped?'var(--ab)':'#ffc85c')+';font:15px "Source Sans 3",sans-serif;color:var(--ai);transform:translateX(-50%);left:calc(8px + '+fraction*100+'% - '+fraction*16+'px)';marker.title=title;marker.setAttribute('aria-label',title);};
      for(const cut of axis.cuts)markerAt(cut.start,cut.end,'Cropped estimated pause · '+format(cut.start)+' – '+format(cut.end)+' · '+Math.round((cut.end-cut.start)/60000)+' min. Click to reveal this period.',true);
      for(const course of visibleCourses())for(const delay of detectDelays(course)){if(delay.end<bounds.start||delay.start>bounds.end||axis.cuts.some(c=>c.start<=delay.start&&c.end>=delay.end))continue;markerAt(Math.max(bounds.start,delay.start),Math.min(bounds.end,delay.end),'Estimated pause · '+course.name+' · '+format(delay.start)+' – '+(delay.ongoing?'ongoing':format(delay.end))+' · '+Math.round((delay.end-delay.start)/60000)+' min. Based on scoring gaps; cause and exact times are unconfirmed.');}
      const bubble=box.querySelector('[data-history-marker-time]');bubble.hidden=!historyDragging;
      if(historyDragging){bubble.textContent=format(axis.toTime(Number(slider.value)));const track=slider.getBoundingClientRect(),rect=box.getBoundingClientRect(),fraction=(Number(slider.value)-Number(slider.min))/Math.max(1,Number(slider.max)-Number(slider.min));bubble.style.left=Math.max(42,Math.min(rect.width-42,track.left-rect.left+8+fraction*(track.width-16)))+'px';bubble.style.top=(track.top-rect.top-27)+'px';}
      const available=hasRoundHistory(masterContext().current,masterContext().scoped);box.querySelector('[data-history-play]').disabled=!available;slider.disabled=!available;box.querySelector('[data-history-play]').textContent=historyPlaying?'Pause':'Play';box.querySelector('[data-history-live]').disabled=historyAt===null&&!visibleCourses().some(course=>coursePlayback.get(course.key)?.at!=null);
      const back=box.querySelector('[data-history-step-back]'),forward=box.querySelector('[data-history-step-forward]');back.textContent='← '+historySpeed+' min';forward.textContent=historySpeed+' min →';back.title='Step backward '+historySpeed+' minutes';forward.title='Step forward '+historySpeed+' minutes';back.disabled=!available||(historyAt??bounds.end)<=bounds.start;forward.disabled=!available||(historyAt??bounds.end)>=bounds.end;
      box.querySelector('[data-history-speed]').value=String(historySpeed);box.querySelector('[data-history-slower]').disabled=historySpeed===1;box.querySelector('[data-history-faster]').disabled=historySpeed===15;
      const view=historyAt===null?null:historyView(masterContext().current,masterContext().scoped,historyAt),time=historyAt===null?'':new Intl.DateTimeFormat('en-US',{timeZone:data.event.TimeZone||'UTC',hour:'numeric',minute:'2-digit'}).format(new Date(view.observedAt??historyAt));
      box.querySelector('[data-history-label]').textContent=!available?'Historical playback unavailable: no usable hole-score timestamps or recorded history.':historyAt===null?(visibleCourses().some(course=>coursePlayback.get(course.key)?.at!=null)?'Individual course times · use this slider to synchronize':'Live · drag the marker to review this round'):time+' · '+view.historySource;
      box.style.cssText='position:relative;inset:auto;grid-column:1 / -1;margin:8px 4px;padding:7px 9px;background:var(--as);color:var(--ai);border:1px solid var(--al);border-radius:5px;font:inherit';root.querySelector('main')?.append(box);box.title='Earlier history is reconstructed from recorded score timestamps and may reflect delayed entries or corrections. Throw movement is replayed only from saved observations. Local history is limited to three rounds and 2 MB.';
    }
    function courseReplay(source){
      const key=source.key;let state=coursePlayback.get(key);if(!state){state={at:embedded?null:historyAt,playing:false,speed:historySpeed,expanded:embedded?false:historyExpanded,dragging:false};coursePlayback.set(key,state);}
      const record=displayRecord(historyStore.entries.find(h=>h.event===event&&h.round===round)),minute=Math.floor(Date.now()/60000),cached=courseReplayCache.get(key);
      if(cached&&cached.source===source&&cached.data===data&&cached.record===record&&cached.at===state.at&&cached.crop===cropLongPauses&&cached.minute===minute)return cached.value;
      const current={...data,model:{...data.model,courses:[source]}};
      const scoped=record?{...record,template:record.template?{...record.template,model:{...record.template.model,courses:record.template.model.courses.filter(c=>c.key===key)}}:record.template,snapshots:record.snapshots.map(s=>({...s,groups:s.groups.filter(g=>g[0]===key)}))}:null;
      const bounds=historyBounds(current,scoped),axis=historyAxis(bounds,cropLongPauses?historyCuts([source],data.event,bounds):[]);
      const value={state,current,record:scoped,bounds,axis,view:state.at===null?current:historyView(current,scoped,state.at)};
      courseReplayCache.set(key,{source,data,record,at:state.at,crop:cropLongPauses,minute,value});return value;
    }
    function analysisForCourse(source,at,eventInfo){
      const key=source.key,time=Math.floor(at/1000),cached=courseAnalysisCache.get(key);
      if(cached&&cached.source===source&&cached.time===time&&cached.capacities===holeCapacities)return cached.value;
      const course=configuredCourse(source),analysis=courseAnalysis(course,eventInfo,at),waitingTotals=new Map(analysis.groups.map(row=>[row.group.key,row.caused])),value={course,analysis,waitingTotals};
      courseAnalysisCache.set(key,{source,time,capacities:holeCapacities,value});return value;
    }
    function playbackFailure(error){
      historyPlaying=false;for(const state of coursePlayback.values())state.playing=false;
      root.querySelector('[data-playback-error]')?.remove();const notice=make('p','History playback paused: '+(error?.message||'Unable to render this time.')+'. Use Refresh to reload course data.',root.querySelector('main')||root);notice.dataset.playbackError='';notice.className='error';notice.setAttribute('role','alert');
    }
    function schedulePlaybackDraw(){
      if(playbackDrawTimer!==null||stopped)return;
      playbackDrawTimer=setTimeout(()=>{playbackDrawTimer=null;if(stopped)return;try{draw();}catch(error){playbackFailure(error);}},0);
    }
    function drawCourseHistory(section,source){
      const replay=courseReplay(source),{state,bounds,axis}=replay;let box=courseHistoryNodes.get(source.key);
      if(!box){
        box=make('div');box.dataset.courseHistory=source.key;box.style.cssText='position:relative;margin:8px 4px 4px;padding:7px 9px;background:var(--as);color:var(--ai);border:1px solid var(--al);border-radius:5px;font:12px "Source Sans 3",sans-serif';
        const toggle=make('button','History',box);toggle.type='button';toggle.dataset.courseHistoryToggle='';toggle.style.cssText='border:0;background:transparent;padding:0;cursor:pointer;font:inherit;text-align:left;color:inherit';const body=make('div','',box);body.dataset.courseHistoryBody='';const row=make('div','',body);row.style.cssText='display:flex;align-items:center;gap:7px;flex-wrap:wrap;margin-top:7px';
        button('Play',row,()=>{const r=courseReplay(source);detachMaster();state.playing=!state.playing;if(state.playing&&(state.at===null||state.at>=r.bounds.end))state.at=r.bounds.start;pinned.delete(source.key);draw();}).dataset.courseHistoryPlay='';
        const change=amount=>{state.speed=Math.max(1,Math.min(15,state.speed+amount));draw();};button('−',row,()=>change(-1)).setAttribute('aria-label','Slow down '+source.name+' history');
        const speed=make('span','',row);speed.dataset.courseHistorySpeed='';button('+',row,()=>change(1)).setAttribute('aria-label','Speed up '+source.name+' history');
        const track=make('div','',row);track.style.cssText='position:relative;flex:1;min-width:160px';const range=make('input','',track);range.type='range';range.step='1000';range.dataset.courseHistorySlider='';range.setAttribute('aria-label',source.name+' history time');range.style.cssText='width:100%;margin:0;touch-action:none';
        const bubble=make('output','',track);bubble.dataset.courseHistoryMarker='';bubble.style.cssText='position:absolute;bottom:100%;transform:translateX(-50%);padding:3px 6px;border-radius:4px;background:var(--ai);color:var(--ab);white-space:nowrap;pointer-events:none';bubble.hidden=true;
        range.onpointerdown=e=>{
          if(e.button!==0)return;e.preventDefault();historyDragCleanup?.();state.dragging=true;state.playing=false;
          // Redrawing reattaches this control and ends Chrome's native range drag.
          // Keep the gesture on the window, with stable bounds, across redraws.
          const rect=range.getBoundingClientRect(),min=Number(range.min),max=Number(range.max),pointer=e.pointerId;
          const move=v=>{if(v.pointerId!==pointer)return;v.preventDefault();const fraction=Math.max(0,Math.min(1,(v.clientX-rect.left-8)/Math.max(1,rect.width-16)));range.value=String(min+fraction*(max-min));range.oninput();};
          const finish=v=>{if(v.pointerId!==pointer)return;move(v);cleanup();draw();};
          const cleanup=()=>{window.removeEventListener('pointermove',move,true);window.removeEventListener('pointerup',finish,true);window.removeEventListener('pointercancel',cancel,true);state.dragging=false;historyDragCleanup=null;};
          const cancel=()=>{cleanup();draw();};historyDragCleanup=cleanup;
          window.addEventListener('pointermove',move,true);window.addEventListener('pointerup',finish,true);window.addEventListener('pointercancel',cancel,true);move(e);
        };
        range.oninput=()=>{const r=courseReplay(source);detachMaster();state.playing=false;const at=r.axis.toTime(Number(range.value));state.at=at>=r.bounds.end&&!r.bounds.complete?null:at;pinned.delete(source.key);draw();};
        button('Live',row,()=>{detachMaster();state.at=null;state.playing=false;pinned.delete(source.key);draw();}).dataset.courseHistoryLive='';
        const ticks=make('div','',body);ticks.style.cssText='display:flex;justify-content:space-between;align-items:center;gap:6px;margin-top:4px;color:var(--am);font-size:11px';make('span','',ticks).dataset.courseHistoryStart='';
        const step=direction=>{const r=courseReplay(source);detachMaster();state.playing=false;const at=r.axis.toTime(r.axis.toOffset(state.at??r.bounds.end)+direction*state.speed*60000);state.at=at>=r.bounds.end&&!r.bounds.complete?null:at;pinned.delete(source.key);draw();};
        const back=button('←',ticks,()=>step(-1));back.dataset.courseHistoryBack='';back.setAttribute('aria-label','Step backward in '+source.name+' history');const forward=button('→',ticks,()=>step(1));forward.dataset.courseHistoryForward='';forward.setAttribute('aria-label','Step forward in '+source.name+' history');make('span','',ticks).dataset.courseHistoryEnd='';
        const cropLabel=make('label','',body);cropLabel.style.cssText='display:inline-flex;align-items:center;gap:4px;margin-top:5px;font-size:11px';const crop=make('input','',cropLabel);crop.type='checkbox';crop.dataset.courseHistoryCrop='';cropLabel.append(document.createTextNode('Crop long pauses'));crop.onchange=()=>{cropLongPauses=crop.checked;state.playing=false;api.storage.local.set({courseTrackerCropDelays:cropLongPauses}).catch(()=>{});draw();};
        make('div','',body).dataset.courseHistoryLabel='';
        const expand=value=>{
          if(courseHistoryNodes.get(source.key)!==box)return;
          detachMaster();state.expanded=value;
          if(!value){detachMaster();state.at=null;state.playing=false;state.dragging=false;pinned.delete(source.key);}
          else if(state.at===null&&eventComplete(data?.event)){const r=courseReplay(data.model.courses.find(c=>c.key===source.key)||source);if(hasRoundHistory(r.current,r.record))state.at=r.bounds.start;}
          schedulePlaybackDraw();
        };
        toggle.onclick=()=>expand(!state.expanded);
        courseHistoryNodes.set(source.key,box);
      }
      section.append(box);
      box.hidden=false;const toggle=box.querySelector('[data-course-history-toggle]');toggle.textContent=(state.expanded?'\u25be':'\u25b8')+' History';toggle.setAttribute('aria-expanded',String(state.expanded));box.querySelector('[data-course-history-body]').hidden=!state.expanded;box.querySelector('[data-course-history-crop]').checked=cropLongPauses;const range=box.querySelector('input[type=range]'),available=hasRoundHistory(replay.current,replay.record);range.min=String(bounds.start);range.max=String(Math.max(axis.max,bounds.start+1000));range.value=String(axis.toOffset(state.at??bounds.end));range.disabled=!available;
      const format=t=>new Intl.DateTimeFormat('en-US',{timeZone:data.event.TimeZone||'UTC',hour:'numeric',minute:'2-digit',second:'2-digit'}).format(new Date(t));
      range.setAttribute('aria-valuetext',format(state.at??bounds.end));box.querySelector('[data-course-history-start]').textContent=format(bounds.start);box.querySelector('[data-course-history-end]').textContent=format(bounds.end);box.querySelector('[data-course-history-speed]').textContent=state.speed+' min/s';
      const track=range.parentElement;for(const old of track.querySelectorAll('[data-course-history-cut]'))old.remove();
      for(const cut of axis.cuts){const marker=button('✂',track,()=>{cropLongPauses=false;state.at=cut.start;state.playing=false;api.storage.local.set({courseTrackerCropDelays:false}).catch(()=>{});draw();});marker.dataset.courseHistoryCut='';marker.title='Cropped pause · '+format(cut.start)+' – '+format(cut.end)+'. Click to reveal.';marker.style.cssText='position:absolute;top:-4px;transform:translateX(-50%);padding:0 2px;font-size:12px;background:var(--ab);color:var(--ai);left:'+((axis.toOffset(cut.start)-bounds.start)/Math.max(1,axis.max-bounds.start)*100)+'%';}
      const back=box.querySelector('[data-course-history-back]'),forward=box.querySelector('[data-course-history-forward]');back.textContent='← '+state.speed+' min';forward.textContent=state.speed+' min →';back.title='Step backward '+state.speed+' minutes';forward.title='Step forward '+state.speed+' minutes';back.disabled=!available||(state.at??bounds.end)<=bounds.start;forward.disabled=!available||(state.at??bounds.end)>=bounds.end;
      const play=box.querySelector('[data-course-history-play]');play.textContent=state.playing?'Pause':'Play';play.disabled=!available;box.querySelector('[data-course-history-live]').disabled=state.at===null;
      const label=box.querySelector('[data-course-history-label]');label.style.cssText='margin-top:4px;color:var(--am)';label.textContent=!available?'Historical playback unavailable: no usable timestamps for this course.':state.at===null?'Live':format(state.at)+' · '+replay.view.historySource;
      const bubble=box.querySelector('[data-course-history-marker]');bubble.hidden=!state.dragging;bubble.textContent=format(state.at??bounds.end);bubble.style.left=(Math.max(0,Math.min(1,(Number(range.value)-Number(range.min))/Math.max(1,Number(range.max)-Number(range.min))))*100)+'%';

    }
    let playerQuery='',selectedSearchPlayer=null,playerSearchBox=null,playerSearchResults=null,playerSearchInput=null;
    let selectedDnfCard=null;
    function highlightDnfCard(){
      for(const node of root.querySelectorAll('[data-dnf-card-highlight]')){if(node.namespaceURI==='http://www.w3.org/2000/svg')node.remove();else{delete node.dataset.dnfCardHighlight;node.classList.remove('player-search-match');}}
      if(!selectedDnfCard)return;
      const section=[...root.querySelectorAll('section[data-course-key]')].find(node=>node.dataset.courseKey===selectedDnfCard.courseKey);if(!section)return;
      const dot=[...section.querySelectorAll('circle[data-motion-key]')].find(node=>node.dataset.motionKey==='group:'+selectedDnfCard.groupKey)||[...section.querySelectorAll('circle[aria-label]')].find(node=>node.getAttribute('aria-label').includes(selectedDnfCard.name));
      if(dot){for(const [stroke,width,radius]of [['white',7,7],['#ffbf00',4,7]]){const ring=document.createElementNS(dot.namespaceURI,'circle');for(const [key,value]of Object.entries({cx:dot.getAttribute('cx'),cy:dot.getAttribute('cy'),r:Number(dot.getAttribute('r'))+radius,fill:'none',stroke,'stroke-width':width,'pointer-events':'none','data-dnf-card-highlight':selectedDnfCard.groupKey,style:'fill:none!important;stroke:'+stroke+'!important;stroke-width:'+width+'!important'}))ring.setAttribute(key,value);dot.ownerSVGElement.append(ring);}}
      else{const badge=section.querySelector('[data-status-count="finished"]');if(badge){badge.classList.add('player-search-match');badge.dataset.dnfCardHighlight=selectedDnfCard.groupKey;}}
    }
    function updatePlayerSearch(){
      if(!playerSearchResults)return;playerSearchResults.replaceChildren();for(const marker of root.querySelectorAll('[data-player-search-highlight]'))marker.remove();for(const node of root.querySelectorAll('.player-search-match'))node.classList.remove('player-search-match');
      highlightDnfCard();const normalize=value=>clean(value).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase(),query=normalize(playerQuery);playerSearchResults.hidden=!query;if(!query||!data?.model)return;
      const matches=[];for(const source of displayData().model.courses){const replay=courseReplay(source),at=replay.state.at??Date.now(),original=replay.view.model.courses[0];if(!original)continue;const course=estimatedPositions(configuredCourse(original),at,replay.view.event);for(const group of course.groups)for(const player of group.players)if(query.split(' ').every(part=>normalize(player.name).includes(part)))matches.push({source,replay,course,group,player,at});}
      if(!matches.length){make('div','No matching player in this round’s available cards.',playerSearchResults);return;}
      for(const {source,replay,course,group,player,at}of matches.filter(match=>selectedSearchPlayer===null||String(match.player.resultId||match.player.name)===selectedSearchPlayer).slice(0,30)){
        const section=[...root.querySelectorAll('section[data-course-key]')].find(node=>node.dataset.courseKey===course.key),dot=[...(section?.querySelectorAll('circle[data-motion-key]')||[])].find(node=>node.dataset.motionKey==='group:'+group.key),status=group.waiting?'not-started':group.finished?'finished':group.pendingSubmission?'pending':'on-course';
        let location;if(group.waiting)location='Not started · Tee time: '+(group.tee||'Unassigned')+(course.shotgun?' · Starting hole '+group.start:'');else if(group.finished||group.pendingSubmission){const timing=pendingCardTiming(group,replay.view.event),end=timing.end??wallClockEpoch(group.calculationEnd,replay.view.event.TimeZone);location=(group.pendingSubmission?'Finished · not submitted':'Finished')+' · Finish time: '+(Number.isFinite(end)?new Intl.DateTimeFormat('en-US',{timeZone:replay.view.event.TimeZone||'UTC',hour:'numeric',minute:'2-digit'}).format(new Date(end)):'Unavailable');}else{const peers=course.groups.filter(g=>!g.waiting&&!g.finished&&!g.pendingSubmission&&g.hole===group.hole),slot=queuePositions(peers,0,1,1,course.shotgun,holeCapacity(course,group.hole)).find(p=>p.group.key===group.key);location=(slot&&(slot.onDeck||slot.t===0)?'Waiting for hole ':'On hole ')+(group.hole||'Unavailable');}
        const score=Number.isFinite(player.scoreToPar)?player.scoreToPar===0?'E':player.scoreToPar>0?'+'+player.scoreToPar:String(player.scoreToPar):'Unavailable',current=source.groups.flatMap(g=>g.players).find(p=>String(p.resultId||p.name)===String(player.resultId||player.name))||player,place=current.place>0?(current.tied?'T':'')+current.place:'Unavailable';
        const row=button(player.name+' · '+player.division+' · Score: '+score+' · '+(replay.state.at===null?'Place: ':'Current place: ')+place+'\n'+course.name+' · '+location+(hidden.has(course.key)?' · Show hidden course':''),playerSearchResults,()=>{selectedSearchPlayer=String(player.resultId||player.name);for(const tip of root.querySelectorAll('.tip.pinned'))if(pinned.get(tip.dataset.course)?.key)tip.querySelector('[aria-label="Dismiss group details"]')?.click();updatePlayerSearch();if(hidden.has(course.key)){hidden.delete(course.key);persist();draw();}const target=[...root.querySelectorAll('section[data-course-key]')].find(n=>n.dataset.courseKey===course.key);target?.scrollIntoView({block:'nearest'});const marker=[...(target?.querySelectorAll('circle[data-motion-key]')||[])].find(n=>n.dataset.motionKey==='group:'+group.key);if(marker)marker.dispatchEvent(new MouseEvent('click'));else target?.querySelector('[data-status-count="'+status+'"],[data-pending-group]')?.dispatchEvent(new MouseEvent('click'));});row.dataset.playerSearchResult=String(player.resultId||player.name);row.style.cssText='display:block;width:100%;text-align:left;white-space:pre-line;margin-top:4px;font:12px "Source Sans 3",sans-serif;padding:5px 7px;background:var(--ab);color:var(--ai);border:1px solid var(--al)';
        if(dot){for(const [stroke,width]of [['white',6],['#f5b800',3]]){const ring=document.createElementNS(dot.namespaceURI,'circle');for(const [key,value]of Object.entries({cx:dot.getAttribute('cx'),cy:dot.getAttribute('cy'),r:Number(dot.getAttribute('r'))+4,fill:'none',stroke,'stroke-width':width,'pointer-events':'none','data-player-search-highlight':'',style:'fill:none!important;stroke:'+stroke+'!important;stroke-width:'+width+'!important'}))ring.setAttribute(key,value);dot.ownerSVGElement.append(ring);}}else{const badge=section?.querySelector('[data-status-count="'+status+'"]')||(status==='pending'?section?.querySelector('[data-pending-group]'):null)||section?.querySelector('h3');badge?.classList.add('player-search-match');}
        if(place==='Unavailable')ensureGroupPlaces(group).then(changed=>{if(changed&&normalize(playerQuery)===query)updatePlayerSearch();}).catch(()=>{});
      }
      if(selectedSearchPlayer===null&&matches.length>30)make('div','Showing 30 matches. Type more of the name to narrow the search.',playerSearchResults);
    }
    function addPlayerSearch(panel){
      if(!playerSearchBox){playerSearchBox=make('div');playerSearchBox.dataset.playerSearch='';playerSearchBox.style.cssText='padding:5px 8px;flex:none;background:var(--ab);color:var(--ai);border-bottom:1px solid var(--al)';const line=make('div','',playerSearchBox);line.style.cssText='display:flex;gap:5px';playerSearchInput=make('input','',line);playerSearchInput.type='search';playerSearchInput.placeholder='Player search';playerSearchInput.setAttribute('aria-label','Player search');playerSearchInput.style.cssText='font:13px "Source Sans 3",sans-serif;padding:4px 7px;border:1px solid var(--al);border-radius:5px;min-width:0;flex:1;background:var(--as);color:var(--ai)';playerSearchInput.oninput=()=>{selectedDnfCard=null;playerQuery=playerSearchInput.value;selectedSearchPlayer=null;updatePlayerSearch();};const clear=button('Clear',line,()=>{selectedDnfCard=null;playerSearchInput.value=playerQuery='';selectedSearchPlayer=null;updatePlayerSearch();playerSearchInput.focus();});clear.setAttribute('aria-label','Clear player search');playerSearchInput.onkeydown=e=>{if(e.key==='Escape'){e.stopPropagation();clear.click();}};playerSearchResults=make('div','',playerSearchBox);playerSearchResults.setAttribute('aria-live','polite');playerSearchResults.style.cssText='max-height:150px;overflow:auto';playerSearchResults.hidden=true;}
      panel.append(playerSearchBox);
    }
    let selectDrawPending=false;
    root.addEventListener('focusout',()=>{queueMicrotask(()=>{if(selectDrawPending&&!stopped&&root.activeElement?.tagName!=='SELECT'){selectDrawPending=false;draw();}});});
    function draw(){
      if(root.activeElement?.tagName==='SELECT'){selectDrawPending=true;return;}
      selectDrawPending=false;
      if(embedded)updateEmbeddedTitle();
      const searchFocused=!!playerSearchInput&&root.activeElement===playerSearchInput,searchSelection=searchFocused?[playerSearchInput.selectionStart,playerSearchInput.selectionEnd]:null;
      if(embedded){host.style.minHeight=host.getBoundingClientRect().height+'px';requestAnimationFrame(()=>host.style.removeProperty('min-height'));}
      infoRenderers.clear();clockUpdates=[];const record=historyStore.entries.find(h=>h.event===event&&h.round===round),view=displayData(),viewNow=()=>historyAt??Date.now();
      const historyBox=root.querySelector('[data-history-controls]');if(historyBox?.isConnected){historyBox.hidden=true;root.append(historyBox);}
      const freshMotion=embedded||options.popup||historyAt!==null||historyPlaying||[...coursePlayback.values()].some(state=>state.at!==null||state.playing);const previousTracks=freshMotion?new Map():new Map([...root.querySelectorAll('svg[data-course-key]')].map(svg=>[svg.dataset.courseKey,svg]));
      // Pop-out and history motion retain numeric coordinates only. Old animated SVG
      // nodes are never reused, reparented or kept alive for the next frame.
      const embeddedMotion=new Map();
      if(freshMotion&&!matchMedia('(prefers-reduced-motion: reduce)').matches)for(const svg of root.querySelectorAll('svg[data-course-key]')){
        const points=new Map();for(const node of svg.querySelectorAll('[data-motion-key][data-track-t]')){const x=Number(node.getAttribute('cx')??node.getAttribute('x')),y=Number(node.getAttribute('cy')??node.getAttribute('y')),t=Number(node.getAttribute('data-track-t')),progress=Number(node.getAttribute('data-track-progress'));if([x,y,t,progress].every(Number.isFinite))points.set(node.dataset.motionKey,{x,y,t,progress});}
        embeddedMotion.set(svg.dataset.courseKey,{shape:svg.dataset.courseShape,points});
      }
      const previousCounts=new Map([...root.querySelectorAll('section[data-course-key]')].flatMap(section=>[...section.querySelectorAll('[data-status-count]')].map(n=>[section.dataset.courseKey+':'+n.dataset.statusCount,n.getAttribute('aria-label')])));
      const scrollTop=root.querySelector('main')?.scrollTop||0;
      const animateUpdates=!freshMotion&&!matchMedia('(prefers-reduced-motion: reduce)').matches&&!(embedded?[...coursePlayback.values()].some(state=>state.playing):historyPlaying);
      for(const track of previousTracks.values())track.getAnimations({subtree:true}).forEach(animation=>animation.cancel());
      for(const box of courseHistoryNodes.values())if(box.isConnected){box.hidden=true;root.append(box);}
      sizeObserver?.disconnect();root.querySelectorAll('article,button.launch').forEach(n=>n.remove());
      for(const tip of root.querySelectorAll('.tip'))if(!pinned.has(tip.dataset.course))tip.remove();
      if(stopped||!context(pageAddress())||settings.showCourseTrackerControls===false&&!embedded){if(historyBox)historyBox.hidden=true;root.querySelectorAll('.tip').forEach(n=>n.remove());return;}
      if(!opened){if(historyBox)historyBox.hidden=true;return;}
      const panel=make('article','',root),header=make('header','',panel);
      if(options.popup){const name=make('div',view?.event.Name||'Event '+event,panel);name.dataset.eventName='';name.style.cssText='font:600 15px/1.4 "Source Sans 3",sans-serif;padding:9px 12px;border-bottom:1px solid #dae2ec;flex-shrink:0';panel.insertBefore(name,header);if(view?.event.Name)document.title=view.event.Name+' · Course traffic';}
      if(panelSize.width)panel.style.width=panelSize.width;if(panelSize.height){panel.style.height=panelSize.height;panel.dataset.userSized='';}

      if(!options.popup&&!embedded)for(const [corner,left,top,rotation] of [['top-left',true,true,0],['top-right',false,true,90],['bottom-right',false,false,180],['bottom-left',true,false,270],['top',null,true,0],['right',false,null,0],['bottom',null,false,0],['left',true,null,0]]){
        const resizeHandle=button('',panel,()=>{});resizeHandle.dataset.resizeHandle=corner;resizeHandle.setAttribute('aria-label','Resize Course traffic from '+corner);resizeHandle.title='Drag to resize, or use arrow keys.';
        resizeHandle.style.cssText=`position:absolute;${left?'left':'right'}:0;${top?'top':'bottom'}:0;width:13px;height:13px;padding:0;border:0;border-radius:0;background:repeating-linear-gradient(135deg,transparent 0 3px,#8694a5 3px 4px);clip-path:polygon(0 0,100% 0,0 100%);transform:rotate(${rotation}deg);cursor:${left===top?'nwse':'nesw'}-resize;touch-action:none;z-index:2`;
        if(left===null)resizeHandle.style.cssText=`position:absolute;left:13px;right:13px;${top?'top':'bottom'}:0;height:5px;padding:0;border:0;background:transparent;cursor:ns-resize;touch-action:none;z-index:2`;
        if(top===null)resizeHandle.style.cssText=`position:absolute;top:13px;bottom:13px;${left?'left':'right'}:0;width:5px;padding:0;border:0;background:transparent;cursor:ew-resize;touch-action:none;z-index:2`;
        const resizePanel=(rect,dx,dy)=>{
          const anchorX=left?rect.right:rect.left,anchorY=top?rect.bottom:rect.top;
          const maxWidth=Math.max(1,left?anchorX-8:innerWidth-8-anchorX),maxHeight=Math.max(1,top?anchorY-8:innerHeight-8-anchorY);
          const width=left===null?rect.width:Math.max(Math.min(320,maxWidth),Math.min(maxWidth,rect.width+(left?-dx:dx))),height=top===null?rect.height:Math.max(Math.min(120,maxHeight),Math.min(maxHeight,rect.height+(top?-dy:dy)));
          host.style.right='auto';host.style.bottom='auto';host.style.left=(left?anchorX-width:anchorX)+'px';host.style.top=(top?anchorY-height:anchorY)+'px';
          panel.style.width=width+'px';panel.style.height=height+'px';panel.dataset.userSized='';panelSize={width:panel.style.width,height:panel.style.height};
        };
        resizeHandle.onpointerdown=e=>{
          if(e.button!==0)return;e.preventDefault();e.stopPropagation();const rect=panel.getBoundingClientRect(),x=e.clientX,y=e.clientY;
          try{resizeHandle.setPointerCapture(e.pointerId);}catch{}
          resizeHandle.onpointermove=v=>resizePanel(rect,v.clientX-x,v.clientY-y);
          resizeHandle.onpointerup=resizeHandle.onpointercancel=()=>{resizeHandle.onpointermove=null;persist();};
        };
        resizeHandle.onkeydown=e=>{const move={ArrowLeft:[-16,0],ArrowRight:[16,0],ArrowUp:[0,-16],ArrowDown:[0,16]}[e.key];if(move){e.preventDefault();e.stopPropagation();resizePanel(panel.getBoundingClientRect(),...move);persist();}};
      }
      sizeObserver=new ResizeObserver(()=>{
        if(!panel.isConnected||(!panel.style.width&&!panel.style.height))return;
        if(panelSize.width===panel.style.width&&panelSize.height===panel.style.height)return;
        panelSize={width:panel.style.width,height:panel.style.height};if(panelSize.height)panel.dataset.userSized='';clamp();persist();
      });sizeObserver.observe(panel);
      const logo=document.createElementNS('http://www.w3.org/2000/svg','svg');logo.dataset.trafficLogo='';logo.setAttribute('viewBox','0 0 24 24');logo.setAttribute('aria-hidden','true');logo.style.cssText='width:18px;height:18px;flex:none;pointer-events:none';
      const iconPart=(tag,attrs)=>{const n=document.createElementNS(logo.namespaceURI,tag);for(const [name,value]of Object.entries(attrs))n.setAttribute(name,value);logo.append(n);return n;};
      iconPart('path',{d:'M9 21h6M12 19v2M6 6H3M6 11H3M6 16H3M18 6h3M18 11h3M18 16h3',fill:'none',stroke:'#013364','stroke-width':1.7,'stroke-linecap':'round'});
      iconPart('rect',{x:6,y:2,width:12,height:17,rx:3,fill:'none',stroke:'#013364','stroke-width':1.7});
      for(const cy of [6,10.5,15])iconPart('ellipse',{cx:12,cy,rx:1.65,ry:1.65,style:'fill:#013364;stroke:none;cursor:inherit'});
      header.append(logo);const title=make('strong','',header);
      const currentRound=Object.values(view?.event.RoundsList||{}).find(r=>String(r.Number)===String(round));
      if(currentRound){const label=make('span',currentRound.Label,title);label.dataset.roundLabel='';label.style.cssText='font-weight:700;white-space:nowrap';}
      const rounds=Object.values(view?.event.RoundsList||{}).sort((a,b)=>Number(a.Number)-Number(b.Number));
      if(rounds.length>1){title.querySelector('[data-round-label]')?.remove();const picker=make('select','',title);picker.setAttribute('aria-label','Choose round');picker.style.cssText='margin-left:5px;font-size:11px';picker.disabled=false;for(const r of rounds){const option=make('option',r.Label,picker);option.value=String(r.Number);}picker.value=String(round);picker.onchange=()=>{if(!options.popup&&!embedded){const rect=panel.getBoundingClientRect();panelSize={width:rect.width+'px',height:rect.height+'px'};}historyDragCleanup?.();autoRoundPending=false;round=picker.value;coursePlayback.clear();courseReplayCache.clear();courseAnalysisCache.clear();if(playbackDrawTimer!==null){clearTimeout(playbackDrawTimer);playbackDrawTimer=null;}for(const box of courseHistoryNodes.values())box.remove();courseHistoryNodes.clear();fitRoundPending=true;historyAt=null;historyExpanded=false;historyPlaying=false;historyDragging=false;historyDragBounds=null;pinned.clear();hidden.clear();rosterEvidence=[];assignmentCache=[];data={event:data.event,model:{courses:[],unplaced:[]}};persist();if(busy){abort?.abort();draw();}else read(true,true,false,true);};}
      clamp();
      if(historyAt!==null){const mode=make('span',' · History',title);mode.style.cssText='font-size:11px;font-weight:400';mode.title=view.historySource;}
      const scaleLabel=make('label','',header);scaleLabel.style.cssText='display:flex;align-items:center;gap:3px;font-size:11px;white-space:nowrap;cursor:pointer';
      const scale=make('input','',scaleLabel);scale.type='checkbox';scale.checked=scaleByPar;scale.setAttribute('aria-label','Scale holes by par');scaleLabel.append(document.createTextNode('Scale by par'));
      const distanceLabel=make('label','',header);distanceLabel.style.cssText=scaleLabel.style.cssText;const distance=make('input','',distanceLabel);distance.type='checkbox';distance.checked=scaleByDistance;distance.setAttribute('aria-label','Scale holes by distance');distanceLabel.append(document.createTextNode('Scale by distance'));
      scaleLabel.title='Scale each hole by par using the layout of the group playing it, or the next approaching group if empty. Mixed layouts within that group are averaged.';
      distanceLabel.title='Scale each hole by distance using the layout of the group playing it, or the next approaching group if empty. Mixed layouts within that group are averaged.';
      const saveScale=()=>{api.storage.local.set({courseTrackerScaleByPar:scaleByPar,courseTrackerScaleByDistance:scaleByDistance}).catch(()=>{});draw();};
      scale.onchange=()=>{scaleByPar=scale.checked;if(scaleByPar)scaleByDistance=false;saveScale();};distance.onchange=()=>{scaleByDistance=distance.checked;if(scaleByDistance)scaleByPar=false;saveScale();};
      const wrapLabel=make('label','',header);wrapLabel.style.cssText=scaleLabel.style.cssText;const wrap=make('input','',wrapLabel);wrap.type='checkbox';wrap.checked=wrapLinear;wrap.setAttribute('aria-label','Wrap tee-time courses');wrapLabel.append(document.createTextNode('Wrap'));wrapLabel.title='Wrap tee-time courses from top left to lower left around the right-hand bend.';
      wrap.onchange=()=>{wrapLinear=wrap.checked;api.storage.local.set({courseTrackerWrap:wrapLinear}).catch(()=>{});draw();};
      const splitLabel=make('label','',header);splitLabel.style.cssText=scaleLabel.style.cssText;const split=make('input','',splitLabel);split.type='checkbox';split.checked=splitByLayout;split.setAttribute('aria-label','Split tracks by layout');splitLabel.append(document.createTextNode('Split by layout'));splitLabel.title='Show separate tracks for layouts on the same course. Mixed-layout groups appear on each layout with that layout’s players.';split.onchange=()=>{const previous=new Map(displayData().model.courses.map(c=>[c.key,{source:c.sourceCourseKey||c.key,state:coursePlayback.get(c.key)}]));splitByLayout=split.checked;trackProjection=recordProjection=null;masterCache=null;courseReplayCache.clear();courseAnalysisCache.clear();coursePlayback.clear();for(const c of displayData().model.courses){const prior=previous.get(c.key)||[...previous.values()].find(v=>v.source===(c.sourceCourseKey||c.key));if(prior?.state)coursePlayback.set(c.key,{...prior.state,playing:false,dragging:false});}for(const node of courseHistoryNodes.values())node.remove();courseHistoryNodes.clear();hidden.clear();pinned.clear();fitRoundPending=true;api.storage.local.set({courseTrackerSplitByLayout:splitByLayout}).catch(()=>{});draw();};
      const refreshButton=button('Refresh',header,()=>read(true));refreshButton.disabled=busy;refreshButton.setAttribute('aria-busy',String(busy));refreshButton.title=busy?(progress||'Refreshing course data…'):'Refresh course data';refreshButton.style.cssText='width:11ch;flex:none;white-space:nowrap;position:relative;overflow:hidden;text-align:center';
      if(busy){const bar=make('span','',refreshButton);bar.dataset.refreshBar='';bar.style.width=(readFraction*100)+'%';bar.setAttribute('role','progressbar');bar.setAttribute('aria-label','Current score loading progress');bar.setAttribute('aria-valuemin','0');bar.setAttribute('aria-valuemax','100');bar.setAttribute('aria-valuenow',String(Math.round(readFraction*100)));}
      if(!root.querySelector('[data-refresh-style]')){const refreshStyle=make('style','',root);refreshStyle.dataset.refreshStyle='';refreshStyle.textContent='[data-refresh-bar]{position:absolute;left:0;bottom:0;height:3px;background:currentColor;pointer-events:none;transition:width .3s ease}@media(prefers-reduced-motion:reduce){[data-refresh-bar]{transition:none}}';}
      if(options.popup){const results=make('a','Results',header);results.href='https://www.pdga.com/live/event/'+event+'/leaders?round='+encodeURIComponent(round||1);results.target='_blank';results.rel='noopener noreferrer';results.style.cssText='color:#315f96;font-size:12px;margin:0 4px';results.title='Open event results';}
      else if(api.runtime?.sendMessage){const popout=button('↗',header,async()=>{popout.disabled=true;try{const handoff={createdAt:Date.now(),preferences:{showCourseTrackerControls:settings.showCourseTrackerControls},courseTrackerView:{event,opened:true,round,historyAt,historyExpanded,historySpeed,hidden:[...hidden],pinned:[...pinned],favorites:[...favorites]},courseTrackerFavorites:{event,favorites:[...favorites]},courseTrackerSnapshot:data?{timingVersion,event,round,savedAt,data:pack(data),rosterEvidence,statusInfo,assignmentCache}:null,courseTrackerCooldown:cooldownUntil,courseTrackerMapWidth:mapWidth,courseTrackerScaleByPar:scaleByPar,courseTrackerScaleByDistance:scaleByDistance,courseTrackerWrap:wrapLinear,courseTrackerSplitByLayout:splitByLayout,courseTrackerAccessibleColors:accessibleColors,courseTrackerColorScheme:colorScheme,courseTrackerDotInterior:dotMode,courseTrackerGroupSize:dotMode==='size',courseTrackerHighlightTopWaits:highlightTopWaits,courseTrackerDarkMode:darkMode,courseTrackerGroupTimeWarnings:groupTimeWarnings,courseTrackerHoleWaitWarnings:holeWaitWarnings,courseTrackerShowHoleTimes:showHoleTimes,courseTrackerHoleCapacity:holeCapacities,courseTrackerCropDelays:cropLongPauses,courseTrackerHistory:historyStore};await api.storage.local.set({['courseTrackerPopout:'+event+':'+round]:handoff});const result=await api.runtime.sendMessage({type:'course-traffic-popout',event,round});if(result?.ok!==true)throw Error(result?.error||'The pop-out could not be opened.');opened=false;persist();draw();}catch(error){popout.disabled=false;popout.title=error.message;}});popout.setAttribute('aria-label','Pop out Course traffic');popout.title='Pop out Course traffic';headerIcon(popout,'M6 18 18 6M7 6h11v11');}
      const closePanel=button('',header,()=>{if(embedded){leaveEmbedded();return;}if(options.popup){window.close();return;}opened=false;abort?.abort();persist();draw();});closePanel.setAttribute('aria-label','Close course traffic');closePanel.title='Close Course traffic';headerIcon(closePanel,'M6 6 18 18M18 6 6 18');
      function headerIcon(control,path){control.textContent='';control.style.cssText='width:32px;height:26px;padding:3px 6px;display:inline-flex;align-items:center;justify-content:center;flex:none;color:#17314f';const icon=document.createElementNS('http://www.w3.org/2000/svg','svg');icon.setAttribute('viewBox','0 0 24 24');icon.setAttribute('aria-hidden','true');icon.style.cssText='width:18px;height:18px;display:block';const line=document.createElementNS(icon.namespaceURI,'path');for(const [key,value]of Object.entries({d:path,fill:'none',stroke:'currentColor','stroke-width':'2.8','stroke-linecap':'round','stroke-linejoin':'round'}))line.setAttribute(key,value);icon.append(line);control.append(icon);}
      if(!options.popup&&!embedded)header.onpointerdown=e=>{if(e.target.closest('button,select,input,label'))return;const rect=host.getBoundingClientRect(),dx=e.clientX-rect.left,dy=e.clientY-rect.top;header.setPointerCapture(e.pointerId);header.onpointermove=v=>{host.style.right='auto';host.style.bottom='auto';host.style.left=Math.max(0,Math.min(innerWidth-rect.width,v.clientX-dx))+'px';host.style.top=Math.max(0,Math.min(innerHeight-45,v.clientY-dy))+'px';};header.onpointerup=()=>{header.onpointermove=null;persist();};};
      const sizes=make('span','',header);sizes.setAttribute('role','group');sizes.setAttribute('aria-label','Course map size');sizes.style.cssText='display:inline-flex;gap:3px';
      const resizeMap=factor=>{const next=mapWidth*factor;if(!Number.isFinite(next)||next<=0)return;mapWidth=next;host.style.setProperty('--course-map-width',mapWidth+'px');api.storage.local.set({courseTrackerMapWidth:mapWidth}).catch(()=>{});};
      const smaller=button('−',sizes,()=>resizeMap(1/1.1)),larger=button('+',sizes,()=>resizeMap(1.1));headerIcon(smaller,'M5 12h14');headerIcon(larger,'M5 12h14M12 5v14');smaller.setAttribute('aria-label','Decrease course map size');larger.setAttribute('aria-label','Increase course map size');smaller.title='Smaller maps';larger.title='Larger maps';host.style.setProperty('--course-map-width',mapWidth+'px');
      addPlayerSearch(panel);const main=make('main','',panel);
      if(view?.error){const error=make('p',view.error,main);error.className='error';error.setAttribute('role','alert');}
      if(!options.publicOnly&&historyAt===null&&(!embedded&&visibleCourses().length===1||!data?.model?.courses.length)&&!visibleCourses().some(course=>coursePlayback.get(course.key)?.at!=null)&&!data?.historyUnavailable&&eventComplete(view?.event)){root.querySelectorAll('.tip').forEach(n=>n.remove());const complete=make('p','Event Complete',main);complete.dataset.eventComplete='';complete.style.cssText='font:600 16px "Source Sans 3",sans-serif;text-align:center;margin:18px 0';if(data?.model?.courses.length){const only=visibleCourses()[0];if(only){const heading=make('h3','',main);make('span',only.name,heading);button('×',heading,()=>{hidden.add(only.key);persist();draw();}).setAttribute('aria-label','Hide '+only.name);main.insertBefore(heading,complete);}drawHistory();button('View Round '+round+' history',main,()=>{historyExpanded=true;historyPlaying=false;historyAt=masterBounds().start;applyMasterTime();persist();draw();});}else button(busy?'Reading history…':'Read round history',main,()=>{historyExpanded=true;read(true,true);}).disabled=busy;updatePlayerSearch();return;}
      if(data?.historyUnavailable)make('p','Historical playback is unavailable for this round: no usable hole-score timestamps or recorded history are available.',main);
      if(!view?.model){make('p',busy?'Reading event and round scores…':'Choose Refresh to read scores.',main);return;}
      const outerView=view,roundAt=historyAt;
      for(const sourceCourse of outerView.model.courses.filter(c=>!hidden.has(c.key))){
        const replay=courseReplay(data.model.courses.find(c=>c.key===sourceCourse.key)||sourceCourse),view=replay.view,historyAt=replay.state.at,viewNow=()=>historyAt??Date.now();
        const course=estimatedPositions(configuredCourse(view.model.courses.find(c=>c.key===sourceCourse.key)||sourceCourse),viewNow(),view.event);
        for(const group of course.groups)group.holeAvailable=Number.isFinite(timeOnHole(group,course,view.event,viewNow()).minutes);
        const pausedCourse=pauseAt(course,viewNow());const section=make('section','',main),heading=make('h3','',section);section.dataset.courseKey=course.key;heading.style.cssText='position:relative;padding-right:32px;min-height:26px';make('span',course.name,heading);const closeCourse=button('×',heading,()=>{hidden.add(course.key);if(!embedded&&visibleCourses().length===1){const remaining=courseReplay(visibleCourses()[0]);selectSingleCourse(remaining);}persist();draw();});closeCourse.setAttribute('aria-label','Hide '+course.name);closeCourse.dataset.hideCourse='';closeCourse.style.cssText='position:absolute;right:0;top:0;flex:none;width:24px;height:24px;padding:0';if(!options.publicOnly&&historyAt===null&&eventComplete(view.event)){make('p','Event Complete',section).dataset.eventComplete='';if(embedded||visibleCourses().length>1)drawCourseHistory(section,data.model.courses.find(c=>c.key===course.key)||sourceCourse);continue;}
        const glowCount=node=>{const old=previousCounts.get(course.key+':'+node.dataset.statusCount);if(animateUpdates&&old!==undefined&&old!==node.getAttribute('aria-label')){const number=node.querySelector('[data-status-number]'),target=number?.querySelector('[data-status-fill]')||number,property=target?.namespaceURI==='http://www.w3.org/2000/svg'?'fill':'backgroundColor';target?.animate([{offset:0,[property]:'transparent'},{offset:.1,[property]:'#ffc247'},{offset:.75,[property]:'#ffc247'},{offset:1,[property]:'transparent'}],{duration:5000,easing:'ease-out'});}};

        if(pausedCourse){const notice=make('div','Ⅱ Play paused (estimated) · wait and hole timers paused',section);notice.dataset.coursePause='';notice.style.cssText='font:11px "Source Sans 3",sans-serif;color:#805800;background:#fff3cc;border:1px solid #ead49b;border-radius:4px;padding:5px 7px;margin:3px 0';notice.title='Detected from a broad scoring silence; scoring timestamps cannot prove the cause or exact suspension times.';}const unknown=course.groups.filter(g=>g.historyPositionUnknown);if(unknown.length){const details=make('details','',section);details.dataset.unknownGroupHistory='';details.style.cssText='font:11px "Source Sans 3",sans-serif;color:var(--am);margin:4px 2px';make('summary',unknown.length+(unknown.length===1?' group has':' groups have')+' no reliable historical positions · bulk-entered scores',details);for(const g of unknown)make('p',(g.tee?'Tee time '+g.tee+' · ':'')+g.players.map(p=>p.name).join(', '),details);}const analytics=analysisForCourse(data.model.courses.find(c=>c.key===course.key)||course,viewNow(),view.event),analysisSource=analytics.course,analysis=analytics.analysis,waitingTotals=analytics.waitingTotals;
        const active=course.groups.filter(g=>!g.finished&&!g.waiting&&!g.pendingSubmission&&!g.historyPositionUnknown),waiting=course.groups.filter(g=>g.waiting).length,finished=course.groups.filter(g=>g.finished).length;
        const worstWaitHoles=new Set(topWaitHoles(analysis.holes).map(h=>h.label));
        const topWaitRanks=new Map(active.filter(g=>qualifiesWaitHighlight(g,waitingTotals.get(g.key))).sort((a,b)=>waitingTotals.get(b.key)-waitingTotals.get(a.key)||a.key.localeCompare(b.key)).slice(0,3).map((g,i)=>[g.key,i+1]));
        function headingCount(kind,label,value){
          const badge=document.createElement('div');badge.dataset.statusCount=kind;badge.setAttribute('role','img');badge.setAttribute('aria-label',`${value} ${kind==='on-course'?label.toLowerCase():'groups '+label.toLowerCase()}`);badge.style.cssText='display:inline-flex;align-items:center;gap:4px;flex:none;font:11px "Source Sans 3",sans-serif;color:#6e7c8c;white-space:nowrap';
          const count=make('span',String(value),badge);count.dataset.statusNumber='';count.style.cssText='display:inline-flex;align-items:center;justify-content:center;flex:none;width:20px;height:20px;border:1px solid #9aa5b1;border-radius:50%;font:11px "Source Sans 3",sans-serif;color:#657487';badge.append(document.createTextNode(label));
          heading.insertBefore(badge,heading.querySelector('[data-hide-course]'));glowCount(badge);bindStatus(badge,kind);return badge;
        }
        heading.firstElementChild.style.flex='0 1 auto';
        const unwrapped=!course.shotgun&&!wrapLinear,onCourseBadge=headingCount('on-course',active.length===1?'Group on course':'Groups on course',active.length);onCourseBadge.style.marginRight=unwrapped?'0':'auto';
        for(const [kind,label]of [['most-remaining','Most remaining'],['fewest-remaining','Fewest remaining']]){const groups=remainingGroups(course.groups,kind);if(!groups.length)continue;const value=Number(dotInterior(groups[0],'remaining')),badge=headingCount(kind,label,value);badge.dataset.remainingSummary=kind;badge.setAttribute('aria-label',label+': '+value+' holes');badge.title=value+' holes remaining · '+groups.length+(groups.length===1?' group':' groups');const dot=badge.querySelector('[data-status-number]');dot.style.backgroundColor=kind==='most-remaining'?'#4e7d9c':'#467d60';dot.style.color='white';} 
        if(historyAt===null&&!eventComplete(view.event)&&globalThis.PDGADnfReview){
          const warnings=PDGADnfReview.detectCourse(course,round);
          if(warnings.length){
            const toggle=button('DNF? '+warnings.length,undefined,()=>{details.hidden=!details.hidden;toggle.setAttribute('aria-expanded',String(!details.hidden));});toggle.dataset.dnfWarnings='';toggle.setAttribute('aria-expanded','false');toggle.style.cssText='flex:none;padding:3px 7px;border:1px solid #d99a36;border-radius:5px;background:#584219;color:#fff0b8;font:700 11px "Source Sans 3",sans-serif';onCourseBadge.style.marginRight='0';toggle.style.marginRight=unwrapped?'0':'auto';onCourseBadge.after(toggle);
            const details=make('div','',section);details.hidden=true;details.dataset.dnfWarningDetails='';details.style.cssText='padding:8px;border:1px solid #d99a36;border-radius:6px;margin:5px 0;font:12px "Source Sans 3",sans-serif';for(const warning of warnings){const entry=make('div','',details);entry.dataset.dnfWarningPlayer=warning.resultID;entry.style.cssText='padding:10px;border:1px solid var(--al,#6b829a);border-radius:5px;margin:0 0 14px';const name=button(warning.name+' ('+warning.division+')',entry,()=>{selectedDnfCard={courseKey:course.key,groupKey:warning.groupKey,name:warning.name};playerQuery=warning.name;selectedSearchPlayer=String(warning.resultID);playerSearchInput.value=playerQuery;details.hidden=true;toggle.setAttribute('aria-expanded','false');updatePlayerSearch();const dot=[...section.querySelectorAll('circle[data-motion-key]')].find(node=>node.dataset.motionKey==='group:'+warning.groupKey);(dot||section).scrollIntoView({block:'nearest'});});name.dataset.dnfPlayer=warning.resultID;name.title='Highlight this player’s card';name.style.cssText='padding:0;border:0;background:transparent;color:inherit;font:700 12px "Source Sans 3",sans-serif;text-align:left;text-decoration:underline;cursor:pointer';make('p',warning.reason,entry).style.cssText='margin:5px 0 8px';PDGADnfReview.holeChips(document,entry,warning);entry.querySelector('table').style.margin='8px 0 0';}const review=make('a','Review DNFs in Tournament Manager',details);review.href='https://www.pdga.com/apps/tournament/manager/'+event+'/round_score_edit#pdga-dnfs';review.target='_blank';review.rel='noopener';
          }
        }
        if(unwrapped){heading.style.whiteSpace='nowrap';heading.firstElementChild.style.cssText+=';min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap';const average=make('span','Avg play time: '+averagePlayTime(course.groups));average.dataset.averagePlayTime='';average.style.cssText='flex:none;margin-right:auto;font:11px "Source Sans 3",sans-serif;white-space:nowrap';heading.insertBefore(average,heading.querySelector('[data-hide-course]'));}
        const historyClock=historyAt===null?null:new Intl.DateTimeFormat('en-US',{timeZone:view.event.TimeZone||'UTC',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:true}).format(new Date(historyAt));
        if(unwrapped&&historyClock){const clock=make('time',historyClock);clock.dataset.historyClock='';clock.setAttribute('aria-label','Historical time: '+historyClock);clock.style.cssText='flex:none;font:600 12px "Source Sans 3",sans-serif;font-variant-numeric:tabular-nums;white-space:nowrap';heading.insertBefore(clock,heading.querySelector('[data-hide-course]'));}
        if(course.shotgun){const badge=headingCount('finished','Finished',finished);const average=make('span','Avg play time: '+averagePlayTime(course.groups));average.style.cssText='flex:none;font:11px "Source Sans 3",sans-serif;white-space:nowrap';average.dataset.averagePlayTime='';heading.insertBefore(average,heading.querySelector('[data-hide-course]'));badge.title='Average play time of completed groups: '+averagePlayTime(course.groups);}
        const pending=course.groups.filter(g=>g.pendingSubmission);
        if(course.shotgun&&pending.length){const row=make('div','',section);row.dataset.pendingSubmissionWarning='';row.style.cssText='display:flex;align-items:center;gap:7px;margin:5px 2px;font:11px "Source Sans 3",sans-serif;color:#5c6d80';const dots=make('div','',row);dots.style.cssText='display:flex;align-items:center;flex-wrap:wrap;gap:5px';for(const g of pending){const dot=button('',dots,()=>{});dot.dataset.pendingGroup=g.key;setDotText(dot,dotInterior(g,dotMode));dot.title=g.players.map(p=>p.name).join(', ')+' — finished, not submitted';dot.setAttribute('aria-label',dot.title);dot.style.cssText='width:13px;height:13px;padding:0;flex:none;border-radius:50%;background:#d69b25;border:1.5px solid white;box-shadow:0 0 0 1px #aabbd0;font:700 '+dotFont(dot.textContent)+'px "Source Sans 3",sans-serif;color:#17314f';bindStatus(dot,'pending');}make('span','Finished · not submitted',row).style.whiteSpace='nowrap';}
        const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');const counts=course.holes.map(h=>active.filter(g=>g.hole===h.label).length),padding=Math.max(0,(Math.max(0,...counts)-1)*7-20);svg.setAttribute('viewBox',`${(course.shotgun?0:-55)-padding} ${-padding} ${(course.shotgun?660:710)+padding*2} ${(course.shotgun?190:95)+padding*2}`);svg.dataset.courseShape=course.shotgun?'shotgun':wrapLinear?'wrapped':'linear';svg.setAttribute('role','img');
        svg.setAttribute('aria-label',course.name+' group positions');section.append(svg);
        const markers=[];const tip=[...root.querySelectorAll('.tip')].find(n=>n.dataset.course===course.key)||make('div','',root);tip.classList.add('tip');tip.dataset.course=course.key;
        function showAnalysis(kind,holeLabel='',pin=false,atPointer,external){
          if(kind==='play'||kind==='wait')kind='timing';
          const id='analysis:'+course.key+':'+kind+':'+holeLabel,state=external?.state||pinned.get(id)||{analysis:kind,hole:holeLabel,layoutId:'',anchor:atPointer||{x:innerWidth-24,y:innerHeight-24}};if(pin&&!external)pinned.set(id,state);const locked=!!external||pinned.has(id);let box=external?.content||[...root.querySelectorAll('.tip')].find(n=>n.dataset.course===id);if(!box)box=make('div','',root);box.dataset.course=id;box.dataset.analysis=kind;box.className='tip analysis-card'+(locked?' pinned':'');box.style.pointerEvents=locked?'auto':'none';const searchBefore=box.querySelector('[data-timing-search]'),searchSelection=searchBefore&&box.getRootNode().activeElement===searchBefore?[searchBefore.selectionStart,searchBefore.selectionEnd]:null;box.replaceChildren();
          make('div',(kind==='hole'?'Hole '+holeLabel:'Timing analysis')+' · '+course.name,box).className='tip-heading';
          if(kind==='hole'&&locked){const label=make('label','Concurrent playing groups: ',box),select=make('select','',label);select.setAttribute('aria-label','Concurrent playing groups');for(let n=1;n<=4;n++){const option=make('option',String(n),select);option.value=String(n);}select.value=String(holeCapacity(course,holeLabel));select.onchange=()=>{holeCapacities[JSON.stringify([event,round,course.key,holeLabel])]=Number(select.value);api.storage.local.set({courseTrackerHoleCapacity:holeCapacities}).catch(()=>{});draw();};make('p','Set from course knowledge. Allows overlapping play in estimates; hole length alone does not establish capacity. Observed live throws also exclude known playing time from waiting.',box).className='analysis-note';}
          const tabs=make('div','',box);tabs.className='analysis-tabs';tabs.setAttribute('role','tablist');if(course.layouts.size>1)for(const [key,label]of [['','Overall'],...[...course.layouts].map(([key,l])=>[key,l.name])]){const tab=button(label,tabs,()=>{state.layoutId=key;if(!external)pinned.set(id,state);showAnalysis(kind,holeLabel,true,state.anchor,external);});tab.setAttribute('role','tab');tab.setAttribute('aria-selected',String(state.layoutId===key));}
          const detail=state.layoutId?courseAnalysis(analysisSource,view.event,viewNow(),state.layoutId):analysis,holes=holeLabel?detail.holes.filter(h=>h.label===holeLabel):detail.holes,mean=values=>values.length?values.reduce((a,b)=>a+b,0)/values.length:null;
          make('p','Estimated from original score-entry times. Playing excludes queue waiting and detected pauses. Completed group-hole records form averages; missing timestamps are omitted. History stops at the selected time.',box).className='analysis-note';
          const table=(headers,rows,sortValues=rows,defaultSort=null)=>{
            const scroll=make('div','',box);scroll.className='analysis-scroll';const t=make('table','',scroll);t.className='analysis-table';const tr=make('tr','',make('thead','',t)),body=make('tbody','',t),key=headers.join('|');state.tableSorts??={};let sorting=state.tableSorts[key]||defaultSort;
            const compare=(a,b)=>{if(a===null||a===undefined||a==='—')return b===null||b===undefined||b==='—'?0:1;if(b===null||b===undefined||b==='—')return -1;const result=typeof a==='number'&&typeof b==='number'?a-b:String(a).localeCompare(String(b),undefined,{numeric:true,sensitivity:'base'});return sorting?.descending?-result:result;};
            const render=()=>{body.replaceChildren();const order=rows.map((_,i)=>i);if(sorting)order.sort((a,b)=>compare(sortValues[a][sorting.column],sortValues[b][sorting.column])||a-b);for(const i of order){const row=make('tr','',body);for(const v of rows[i])make('td',String(v??'—'),row);}for(const [i,th]of [...tr.children].entries()){th.setAttribute('aria-sort',sorting?.column===i?(sorting.descending?'descending':'ascending'):'none');th.firstChild.textContent=headers[i]+(sorting?.column===i?(sorting.descending?' ▾':' ▴'):'');}};
            headers.forEach((h,i)=>{const th=make('th','',tr),control=button(h,th,()=>{sorting={column:i,descending:sorting?.column===i?!sorting.descending:false};state.tableSorts[key]=sorting;render();box.querySelector('[data-timing-search]')?.dispatchEvent(new Event('input'));});control.title='Sort by '+h;control.style.cssText='font:inherit;font-weight:inherit;color:inherit;background:transparent;border:0;padding:0;white-space:nowrap;text-align:inherit';});render();if(!rows.length)make('p','No timestamped records yet.',scroll);return t;
          };
          make('h4',kind==='timing'?'Time and waiting per hole':'Time per hole',box);table(['Hole','Par','Distance','Avg score','Avg play','Avg wait','Wait caused','Cards'],holes.map(h=>[h.label,h.pars.join(' / ')||'—',h.distances.length?h.distances.join(' / ')+' ft':'—',Number.isFinite(h.averageScore)?h.averageScore.toFixed(2):'—',analysisMinutes(h.playMinutes),analysisMinutes(h.waitMinutes),waitingTotalText(h.caused),h.samples]),holes.map(h=>[h.label,h.pars[0]??null,h.distances[0]??null,h.averageScore,h.playMinutes,h.waitMinutes,h.caused,h.samples]),kind==='timing'?{column:6,descending:true}:null).dataset.holeAnalysisTable='';
          if(kind==='hole'){make('h4','Cards on this hole',box);table(['Group','Players','Playing','Waiting','Status'],holes.flatMap(h=>h._intervals).map(r=>[(course.shotgun?'Starting hole ':'Tee time ')+(course.shotgun?r.g.start:r.g.tee),r.g.players.map(p=>p.name).join(', '),analysisMinutes(r.play),analysisMinutes(r.wait),r.completed?'Completed':'In progress'])).dataset.holeCardTable='';}
          if(kind==='timing'){make('h4','Timing per group',box);waitingHelp(box.lastChild);const timingRows=detail.groups.map(r=>[(course.shotgun?'Starting hole ':'Tee time ')+(course.shotgun?r.group.start:r.group.tee),r.group.players.map(p=>p.name).join(', '),r.elapsed,r.waiting,r.caused]);table(['Group','Players','Elapsed','Total wait','Total wait caused'],timingRows.map(r=>[r[0],r[1],Number.isFinite(r[2])?String(Math.floor(Math.round(r[2])/60))+':'+String(Math.round(r[2])%60).padStart(2,'0'):'—',analysisMinutes(r[3]),waitingTotalText(r[4])]),timingRows,{column:2,descending:true}).dataset.groupWaitTable='';}
          if(!pin&&!locked)for(const extra of box.querySelectorAll('[data-card-time-table],[data-hole-card-table],[data-wait-rank-table]')){const scroll=extra.parentNode;scroll.previousElementSibling?.remove();scroll.remove();}
          if(kind!=='hole'){const sizes=new Map();for(const record of detail.groups){const size=record.group.layoutGroupSize??record.group.players.length;if(!sizes.has(size))sizes.set(size,[]);sizes.get(size).push(record);}const rows=[...sizes].sort((a,b)=>a[0]-b[0]).map(([size,records])=>{const finished=records.filter(r=>r.group.finished&&Number.isFinite(r.elapsed)),waits=records.map(r=>r.waiting).filter(Number.isFinite),caused=records.map(r=>r.caused).filter(Number.isFinite);return [size,records.length,finished.length,mean(finished.map(r=>r.elapsed)),mean(waits),mean(caused)];});make('h4','Card size',box);table(['Players per card','Groups','Finished','Avg play','Avg wait','Avg wait caused'],rows.map(r=>[...r.slice(0,3),analysisMinutes(r[3]),analysisMinutes(r[4]),waitingTotalText(r[5])]),rows).dataset.cardSizeTable='';}          const search=timingSearch(box,state);timingSections(box,state);if(searchSelection){search.focus({preventScroll:true});search.setSelectionRange(...searchSelection);}
          const close=button('×',box,()=>{pinned.delete(id);box.remove();persist();});close.setAttribute('aria-label','Dismiss group details');close.style.cssText='position:absolute;right:8px;top:8px;width:24px;height:24px;padding:0';if(!locked||external)close.remove();if(!external){const rect=box.getBoundingClientRect(),at=state.anchor;box.style.left=Math.max(8,Math.min(innerWidth-rect.width-8,at.x-rect.width-12))+'px';box.style.top=Math.max(8,Math.min(innerHeight-rect.height-8,at.y-rect.height-12))+'px';}if(pin&&!external)persist();
        }
        function bindAnalysis(target,kind,holeLabel=''){if(kind==='play'||kind==='wait')kind='timing';const id='analysis:'+course.key+':'+kind+':'+holeLabel;target.dataset.courseTip=id;target.setAttribute('role','button');target.setAttribute('tabindex','0');target.style.cursor='pointer';target.dataset.clickable='';for(const title of target.querySelectorAll('title'))title.textContent='Click for details';if(kind==='hole')target.dataset.holeClickable='';const border=()=>[...(target.ownerSVGElement?.querySelectorAll('[data-hole-hover-border]')||[])].find(node=>node.dataset.holeHoverBorder===holeLabel);target.onmouseenter=target.onfocus=()=>{if(kind==='hole'){const node=border();if(node){node.style.display='';node.parentNode.append(node);}}};target.onmouseleave=target.onblur=()=>{if(kind==='hole'){const node=border();if(node)node.style.display='none';}if(!pinned.has(id))[...root.querySelectorAll('.tip')].find(n=>n.dataset.course===id)?.remove();};target.onclick=e=>{e.stopPropagation();const rect=target.getBoundingClientRect();showAnalysis(kind,holeLabel,true,{x:e.clientX||rect.left,y:e.clientY||rect.top});};target.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();target.onclick(e);}};}
        function bindStatus(badge,kind){const statusId='status:'+course.key+':'+kind;badge.dataset.courseTip=statusId;badge.dataset.clickable='';for(const title of badge.querySelectorAll('title'))title.textContent='Click for details';badge.onmouseenter=badge.onfocus=()=>{};badge.onmouseleave=badge.onblur=()=>{if(!pinned.has(statusId)){const list=[...root.querySelectorAll('.tip')].find(n=>n.dataset.course===statusId);list?.remove();}};badge.setAttribute('role','button');badge.setAttribute('tabindex','0');badge.style.cursor='pointer';badge.onclick=e=>{const id='status:'+course.key+':'+kind,rect=badge.getBoundingClientRect();pinned.set(id,{status:kind,anchor:{x:e.clientX||rect.left,y:e.clientY||rect.top}});showStatus(kind);persist();};badge.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();badge.onclick(e);}};}
        function showStatus(kind,hover=false,atPointer,external){const id='status:'+course.key+':'+kind,state=external?.state||pinned.get(id)||(hover?{anchor:atPointer}:null);if(!state)return;const locked=!!external||pinned.has(id);let list=external?.content||[...root.querySelectorAll('.tip')].find(n=>n.dataset.course===id);if(!list)list=make('div','',root);list.className=locked?'tip pinned':'tip';list.dataset.course=id;list.dataset.groupStatusList=kind;list.dataset.csvHeaders=JSON.stringify(['Division','Players','Group size',course.shotgun?'Starting hole':'Tee time',...(kind==='finished'||kind==='pending'||kind==='on-course'?['Start Time',...(kind==='on-course'?['Current hole']:['End Time']),'Elapsed Time (min)']:[]),...(kind==='waiting-rank'?['Wait caused (card-minutes)']:[])]);if(kind==='most-remaining'||kind==='fewest-remaining')list.dataset.csvHeaders=JSON.stringify(['Division','Players','Group size',course.shotgun?'Starting hole':'Tee time','Current hole','Holes remaining']);list.style.pointerEvents=locked?'auto':'none';const searchBefore=list.querySelector('[data-timing-search]'),searchSelection=searchBefore&&list.getRootNode().activeElement===searchBefore?[searchBefore.selectionStart,searchBefore.selectionEnd]:null;list.replaceChildren();
          make('div',(kind==='most-remaining'?'Most holes remaining':kind==='fewest-remaining'?'Fewest holes remaining':kind==='waiting-rank'?'Combined waiting time ranking':kind==='pending'?'All holes scored — awaiting submission':kind==='finished'?'Finished':kind==='on-course'?'Groups on course':'Not started')+' — '+course.name,list).className='tip-heading';
          const groups=kind==='most-remaining'||kind==='fewest-remaining'?remainingGroups(course.groups,kind):kind==='waiting-rank'?[...course.groups].sort((a,b)=>(waitingTotals.get(b.key)??-1)-(waitingTotals.get(a.key)??-1)||a.key.localeCompare(b.key)):statusGroups(course.groups,kind);
          if(kind==='waiting-rank')waitingHelp(list.querySelector('.tip-heading'));
          if(!groups.length)make('p','No groups.',list);
          for(const g of groups){const row=make('div','',list);row.className='tip-player';row.dataset.groupKey=g.key;row.dataset.csvRecord=JSON.stringify(statusCsvRecord(g,course,view.event,round,viewNow(),kind,waitingTotals.get(g.key)));row.style.cssText='display:block;margin-top:6px';const divisions=[...new Set(g.players.map(p=>p.division))].join(', ');make('strong',(kind==='not-started'?(g.tee||'Time unassigned')+' · ':'')+divisions,row);make('div',g.players.map(p=>p.name).join(', '),row);if(kind==='most-remaining'||kind==='fewest-remaining'){make('div',(course.shotgun?'Starting hole '+g.start:'Tee time '+(g.tee||'Unassigned'))+' · Hole '+g.hole+' · '+dotInterior(g,'remaining')+' holes remaining',row);row.dataset.csvRecord=JSON.stringify({...statusCsvRecord(g,course,view.event,round,viewNow(),'on-course',waitingTotals.get(g.key)),'Holes remaining':Number(dotInterior(g,'remaining'))});}
            if(kind==='waiting-rank')make('div',waitingTotalText(waitingTotals.get(g.key))+' · Group · '+(course.shotgun?'Starting hole: '+(g.start||'Unassigned'):'Tee time: '+(g.tee||'Unassigned')),row).dataset.waitingTotal='';
            if(kind==='on-course'){const queue=queuePositions(course.groups.filter(v=>!v.waiting&&!v.finished&&v.hole===g.hole),0,1,1,course.shotgun,holeCapacity(course,g.hole)),position=queue.find(v=>v.group.key===g.key);const location=make('div',(position&&position.t===0?'Waiting for hole ':'Hole ')+(g.hole||'unavailable'),row);location.dataset.groupHole='';location.style.cssText='color:#c6d8eb;margin-top:3px';}
            if(kind==='finished'||kind==='on-course'||kind==='pending'){const pendingTime=kind==='pending'?pendingCardTiming(g,view.event):null,start=pendingTime?pendingTime.start:g.calculationStart!==undefined?g.calculationStart:g.actualStart,end=pendingTime?pendingTime.end:g.calculationEnd,clock=value=>!Number.isFinite(value)?'Unavailable':pendingTime?new Intl.DateTimeFormat('en-US',{timeZone:view.event.TimeZone||'UTC',hour:'2-digit',minute:'2-digit'}).format(new Date(value)):new Date(value).toISOString().slice(11,16),duration=pendingTime?Number.isFinite(pendingTime.minutes)?Math.floor(pendingTime.minutes/60)+':'+String(Math.floor(pendingTime.minutes%60)).padStart(2,'0'):'Unavailable':kind==='on-course'?groupElapsed(g,view.event,round,viewNow()):Number.isFinite(start)&&Number.isFinite(end)?groupElapsed(g,view.event,round,viewNow()):'Unavailable';const timing=make('div','',row);timing.dataset.finishedTiming='';if(pendingTime)timing.title='End time is the recorded final-hole score time; the card has not been submitted.';timing.style.cssText='display:flex;flex-wrap:wrap;gap:3px 12px;margin-top:4px;font-size:12px;color:#c6d8eb';for(const [label,value]of [['Start time',Number.isFinite(start)?clock(start):g.tee||'Unavailable'],...(kind!=='on-course'?[['End time',clock(end)]]:[]),['Elapsed time',duration]])make('span',label+': '+value,timing);}}
          const search=timingSearch(list,state);if(searchSelection){search.focus({preventScroll:true});search.setSelectionRange(...searchSelection);}
          const close=button('×',list,()=>{pinned.delete(id);list.remove();persist();});close.setAttribute('aria-label','Dismiss group details');close.style.cssText='position:absolute;right:5px;top:5px;width:24px;height:24px;padding:0;background:white;color:#17314f';if(!locked||external)close.remove();if(!external){const box=list.getBoundingClientRect(),at=state.anchor;list.style.left=Math.max(8,Math.min(innerWidth-box.width-8,at.x-box.width-12))+'px';list.style.top=Math.max(8,Math.min(innerHeight-box.height-8,at.y-box.height-12))+'px';
        }
        }
        infoRenderers.set(course.key,{analysis:entry=>showAnalysis(entry.state.analysis,entry.state.hole,true,entry.state.anchor,entry),status:entry=>showStatus(entry.state.status,false,entry.state.anchor,entry)});
        const scaled=scaledHoles(course),sizes=new Map(scaled.map(h=>[h.label,h])),distances=scaled.filter(h=>h.distance>0),averageDistance=distances.length?distances.reduce((sum,h)=>sum+h.distance,0)/distances.length:1;
        const weight=hole=>{const h=sizes.get(hole.label)||hole;return scaleByDistance?(h.distance||averageDistance):scaleByPar?h.par:1;},total=course.holes.reduce((sum,h)=>sum+weight(h),0);let offset=0,anchor=pinned.get(course.key)?.anchor;
        if(scaleByDistance&&distances.length<course.holes.length)make('small',distances.length?'Missing hole distances use the course average.':'Distance unavailable; holes shown with equal lengths.',section);
        function positionTip(){if(!tip.textContent)return;const box=tip.getBoundingClientRect(),at=anchor||{x:innerWidth-20,y:innerHeight-20};tip.style.left=Math.max(8,Math.min(innerWidth-box.width-8,at.x-box.width-12))+'px';tip.style.top=Math.max(8,Math.min(innerHeight-box.height-8,at.y-box.height-12))+'px';}
        function displayTip(text,isPinned,playerDetails,holeTiming){
          tip.textContent='';if(!text){delete tip.dataset.shownGroup;tip.finishMarker?.remove();tip.finishMarker=null;tip.hoverIndicator?.remove();tip.hoverIndicator=null;}tip.classList.toggle('pinned',isPinned);tip.style.pointerEvents=isPinned?'auto':'none';
          const players=playerDetails||pinned.get(course.key)?.players||[];
          const tail=players.map(p=>p.line).join('\n'),hasRoster=players.length&&players.every(p=>p.line)&&text.endsWith(tail);
          const lines=(hasRoster?text.slice(0,-tail.length):text).trim().split('\n');
          if(text){make('div',lines.shift(),tip).className='tip-heading';
            const metrics=make('div');metrics.className='tip-metrics';const activeCount=holeTiming?.fullGroupSize||players.length;if(activeCount>0&&activeCount<=2){const notice=make('div','⚑ Unusually small group: '+activeCount+(activeCount===1?' player':' players')+'. Group data may be incomplete.',tip);notice.dataset.smallGroupWarning='';notice.style.cssText='color:#fde68a;background:#fbbf241a;border:1px solid #fbbf2466;border-radius:4px;padding:5px 7px;margin:7px 0;font:600 11px "Source Sans 3",sans-serif;white-space:normal';}
            for(const line of lines){const match=line.match(/^(Tee time|Starting hole|Elapsed time|Last score update|Wait caused|Time on this hole|Time waiting on tee|Time waiting):\s*(.*)$/);
              if(match){if(!metrics.parentNode)tip.append(metrics);const row=make('div','',metrics);row.className='tip-metric';make('span',match[1]+':',row);const value=make('strong',match[2],row);if(match[1]==='Wait caused'){waitingHelp(row.firstElementChild);row.style.whiteSpace='nowrap';row.title='Estimated combined waiting time across all following cards, based on original score entries.';}if(match[1]==='Time on this hole'||match[1]==='Time waiting on tee'||match[1]==='Time waiting'){value.dataset.holeTimeGroup=holeTiming?.key||pinned.get(course.key)?.key||'';const warning=groupTimeWarnings&&!holeTiming?.paused&&holeWarning(holeTiming?.minutes??(isPinned?pinned.get(course.key)?.holeTiming?.minutes:null),false,colorScheme);if(warning){value.dataset.holeTimeWarning='';value.style.cssText='background:'+warning.detailColor+';color:'+(warning.ink||(warning.intensity<.5?'#17314f':'white'))+';padding:1px 5px;border-radius:4px';}}}
              else if(line){const note=make('div',line,tip);note.className=line.startsWith('Layout:')?'tip-layout':'tip-note';if(line==='Scoring data is stale.'){note.dataset.staleWarning='';note.style.cssText='color:#facc15;background:#facc151a;border:1px solid #facc1566;border-radius:4px;padding:4px 6px;margin:5px 0;font-weight:700';}}}
            if(hasRoster){const roster=make('div','',tip);roster.className='tip-players';for(const p of players){const row=make('div','',roster);row.className='tip-player';row.dataset.csvRecord=JSON.stringify({Name:p.name,Division:p.division,Place:p.place??'',Tied:!!p.tied,'Score relative to par':Number.isFinite(p.scoreToPar)?p.scoreToPar:''});const score=p.line.match(/ · ([+−-]?\d+|E|—)(?= — |;|$)/);const label=score?p.line.replace(score[0],''):p.line;
              const name=make('span','',row);
              if(isPinned&&new Set(players.map(p=>p.division)).size>1&&scorecardUrl(event,p.division,round)){const a=make('a',p.name,name);a.href=scorecardUrl(event,p.division,round);a.target='_blank';a.rel='noopener noreferrer';name.append(document.createTextNode(label.slice(p.name.length)));}else name.textContent=label;
              const place=make('small',p.place>0?(p.tied?'T':'')+p.place+' ·':'— ·',row);place.dataset.playerPlace='';place.title=p.place>0?'Current division placing; historical placing is not reconstructed.':'Division placing is unavailable in this feed.';place.style.cssText='flex:none;color:#c6d8eb;font:600 11px "Source Sans 3",sans-serif';row.insertBefore(place,name);const scoreText=p.recordedDnf?'DNF':p.scoreToPar!==undefined?(Number.isFinite(p.scoreToPar)?p.scoreToPar===0?'E':p.scoreToPar>0?'+'+p.scoreToPar:String(p.scoreToPar):'—'):score?.[1];keeperIndicator(row,p.keeperStatus);if(scoreText!==undefined)make('strong',scoreText,row).className='tip-score';}}
          }
          if(isPinned){

            const linked=players.filter(p=>scorecardUrl(event,p.division,round));
            const link=(player,label)=>{const a=document.createElement('a');a.textContent=label;a.href=scorecardUrl(event,player.division,round);a.target='_blank';a.rel='noopener noreferrer';a.style.cssText='color:#afd8ff;text-decoration:underline';a.title='Open division scores for the selected round';tip.append(a);};
            if(linked.length&&new Set(players.map(p=>p.division)).size===1){tip.append(document.createTextNode('\n'));link(linked[0],'View division scores');}
            else if(linked.length&&!hasRoster){
              const tail=players.map(p=>p.line).join('\n');
              if(players.every(p=>p.line)&&text.endsWith(tail)){tip.textContent=text.slice(0,-tail.length);players.forEach((p,i)=>{if(i)tip.append(document.createTextNode('\n'));if(scorecardUrl(event,p.division,round))link(p,p.name);else tip.append(document.createTextNode(p.name));tip.append(document.createTextNode(p.line.slice(p.name.length)));});}
              else linked.forEach(p=>{tip.append(document.createTextNode('\n'));link(p,p.name);});
            }
          }
          if(isPinned){const group=course.groups.find(g=>g.key===pinned.get(course.key)?.key);if(group){const id=JSON.stringify([course.key,group.players.map(p=>String(p.resultId||p.name)).sort()]);const favorite=button(favorites.has(id)?'★ Favorited':'☆ Favorite group',tip,()=>{if(favorites.has(id))favorites.delete(id);else favorites.add(id);persist();draw();});favorite.setAttribute('aria-label','Favorite group');favorite.setAttribute('aria-pressed',String(favorites.has(id)));favorite.style.cssText='margin-top:8px;background:#253e5e;color:#ffe19a;border:1px solid #7890ab';groupFooter(tip);}
            const close=button('×',tip,()=>{pinned.delete(course.key);displayTip('',false);persist();});close.setAttribute('aria-label','Dismiss group details');close.style.cssText='position:absolute;right:5px;top:5px;width:24px;height:24px;padding:0;display:flex;align-items:center;justify-content:center;background:#fff;color:#17314f;font:20px/1 "Source Sans 3",sans-serif';}
          positionTip();
        }
        const previous=previousTracks.get(course.key),oldNodes=new Map(previous?[...previous.querySelectorAll('[data-motion-key]')].map(n=>[n.dataset.motionKey,n]):[]),motionFrames=[];
        svg.dataset.courseKey=course.key;
        let motionPosition=null;const divisionPillPositions=[];
        const shape=(tag,attrs,text)=>{
          const key=attrs['data-motion-key'],old=key&&oldNodes.get(key),n=old||document.createElementNS(svg.namespaceURI,tag);
          const x=Number(n.getAttribute('cx')??n.getAttribute('x')),y=Number(n.getAttribute('cy')??n.getAttribute('y')),newX=Number(attrs.cx??attrs.x),newY=Number(attrs.cy??attrs.y),fill=n.getAttribute('fill'),stroke=n.getAttribute('stroke');
          const oldT=n.hasAttribute('data-track-t')?Number(n.getAttribute('data-track-t')):null,oldProgress=Number(n.getAttribute('data-track-progress'));
          if((attrs.cx!==undefined||attrs.x!==undefined)&&motionPosition){attrs['data-track-t']=motionPosition.t;attrs['data-track-progress']=motionPosition.progress;}
          if(old){oldNodes.delete(key);n.getAnimations().forEach(a=>a.cancel());n.replaceChildren();}
          for(const [k,v]of Object.entries(attrs))n.setAttribute(k,v);if(text)n.textContent=text;svg.append(n);
          const snapshot=embeddedMotion.get(course.key),prior=key&&snapshot?.points.get(key);
          if(freshMotion&&prior&&motionPosition&&snapshot.shape===svg.dataset.courseShape&&Number.isFinite(newX)&&Number.isFinite(newY)&&(prior.x!==newX||prior.y!==newY))motionFrames.push({node:n,frames:trackMotion(prior,{...motionPosition,x:newX,y:newY},course.shotgun,wrapLinear)});
          if(animateUpdates&&previous&&key){const from={},to={};
            if(old&&(attrs.cx!==undefined||attrs.x!==undefined)&&(x!==newX||y!==newY)){from.transform=`translate(${x-newX}px,${y-newY}px)`;to.transform='translate(0px,0px)';}
            if(old&&fill&&fill!==attrs.fill){from.fill=fill;to.fill=attrs.fill;}
            if(old&&stroke&&stroke!==attrs.stroke){from.stroke=stroke;to.stroke=attrs.stroke;}
            if(!old){from.opacity=0;to.opacity=1;}
            if(Object.keys(from).length){const followsTrack=from.transform&&oldT!==null&&motionPosition&&previous.dataset.courseShape===svg.dataset.courseShape;const frames=followsTrack?trackMotion({t:oldT,x,y,progress:oldProgress},{...motionPosition,x:newX,y:newY},course.shotgun,wrapLinear):[from,to];if(followsTrack){Object.assign(frames[0],from,{transform:frames[0].transform});Object.assign(frames[frames.length-1],to,{transform:frames[frames.length-1].transform});}n.animate(frames,{duration:900,easing:'ease-out'});}
          }return n;
        };
        const showFinishLine=group=>{
          tip.finishMarker?.remove();tip.finishMarker=null;
          if(!course.shotgun)return;
          const index=course.holes.findIndex(h=>String(h.label)===String(group.start));if(index<0)return;
          const finish=course.holes[(index+course.holes.length-1)%course.holes.length];
          const at=course.holes.slice(0,index).reduce((sum,h)=>sum+weight(h)/total,0),p=point(at,true,wrapLinear);
          const marker=document.createElementNS(svg.namespaceURI,'g');marker.dataset.groupFinish=group.key;marker.setAttribute('aria-label','Finishes after hole '+finish.label);marker.setAttribute('pointer-events','none');
          const title=document.createElementNS(svg.namespaceURI,'title');title.textContent='Finishes after hole '+finish.label;marker.append(title);
          for(let row=0;row<6;row++)for(let col=0;col<2;col++){
            const cell=document.createElementNS(svg.namespaceURI,'polygon'),points=[];
            for(const [u,v]of [[col*3-3,row*4-12],[(col+1)*3-3,row*4-12],[(col+1)*3-3,(row+1)*4-12],[col*3-3,(row+1)*4-12]])points.push((p.x-p.ny*u+p.nx*v)+','+(p.y+p.nx*u+p.ny*v));
            cell.setAttribute('points',points.join(' '));cell.setAttribute('fill',(row+col)%2?'#fff':'#003462');marker.append(cell);
          }
          (previous?.isConnected?previous:svg).append(marker);tip.finishMarker=marker;
        };
        for(const hole of course.holes){
          const width=weight(hole)/total,groups=active.filter(g=>g.hole===hole.label),points=[];for(let j=0;j<=18;j++){const p=point(offset+width*j/18,course.shotgun,wrapLinear);points.push(`${p.x},${p.y}`);}const segment=shape('polyline',{'data-motion-key':'hole:'+hole.label,points:points.join(' '),fill:'none',stroke:groups.length?color(groups.length,colorScheme):'#dce3ec','stroke-width':22});
          const hoverSides=[[],[]];for(let j=0;j<=32;j++){const at=point(offset+width*j/32,course.shotgun,wrapLinear);hoverSides[0].push([at.x+at.nx*10.5,at.y+at.ny*10.5]);hoverSides[1].push([at.x-at.nx*10.5,at.y-at.ny*10.5]);}
          shape('path',{'data-hole-hover-border':hole.label,d:'M'+[...hoverSides[0],...hoverSides[1].reverse()].map(p=>p.join(',')).join(' L')+' Z',fill:'none',stroke:'#5a9ee8','stroke-width':2,'stroke-linejoin':'round','pointer-events':'none',style:'display:none'});
          const mid=point(offset+width/2,course.shotgun,wrapLinear),label=shape('text',{'data-hole-number':hole.label,x:mid.x+mid.nx*26,y:mid.y+mid.ny*26+4,'text-anchor':'middle'},hole.label);
          const holeStats=analysis.holes.find(h=>h.label===hole.label),waitBadge=showHoleTimes?shape('text',{x:mid.x-mid.nx*25,y:mid.y-mid.ny*25+4,'text-anchor':'middle','data-hole-time':hole.label,style:'font:600 10px "Source Sans 3",sans-serif;fill:var(--am)'},analysisMinutes(holeStats?.playMinutes)):null;
          if(!pausedCourse&&holeWaitWarnings&&worstWaitHoles.has(hole.label)){
            const sides=[[],[]];for(let j=0;j<=24;j++){const at=point(offset+width*j/24,course.shotgun,wrapLinear);sides[0].push([at.x+at.nx*15,at.y+at.ny*15]);sides[1].push([at.x-at.nx*15,at.y-at.ny*15]);}
            const outline='M'+[...sides[0],...sides[1].reverse()].map(p=>p.join(',')).join(' L')+' Z';
            shape('path',{'data-motion-key':'hole-wait-base:'+hole.label,d:outline,fill:'none',stroke:'white','stroke-width':4,'stroke-linejoin':'round','pointer-events':'none'});
            const warning=shape('path',{'data-motion-key':'hole-wait-highlight:'+hole.label,'data-worst-hole-wait':hole.label,d:outline,fill:'none',stroke:'#0072b2','stroke-width':2,'stroke-dasharray':'4 3','stroke-linejoin':'round','pointer-events':'stroke'});const hint=document.createElementNS(svg.namespaceURI,'title');hint.textContent='Top wait caused on this course: Hole '+hole.label+' · '+waitingTotalText(holeStats.caused);warning.append(hint);bindAnalysis(warning,'hole',hole.label);
            const outlinePoints=[...sides[0],...sides[1]],bottom=Math.max(...outlinePoints.map(p=>p[1])),left=Math.min(...outlinePoints.map(p=>p[0])),right=Math.max(...outlinePoints.map(p=>p[0])),curved=Math.abs(mid.nx)>.01;let minutes;
            if(curved){
              let guidePoints=[...(Math.max(...sides[0].map(p=>p[1]))>=Math.max(...sides[1].map(p=>p[1]))?sides[0]:sides[1])];if(guidePoints[0][0]>guidePoints[guidePoints.length-1][0])guidePoints.reverse();const distances=[0];for(let i=1;i<guidePoints.length;i++)distances.push(distances[i-1]+Math.hypot(guidePoints[i][0]-guidePoints[i-1][0],guidePoints[i][1]-guidePoints[i-1][1]));const lowest=guidePoints.reduce((best,p,i)=>p[1]>guidePoints[best][1]?i:best,0),fraction=Math.max(.25,Math.min(.75,distances[lowest]/distances[distances.length-1])),guideId='traffic-hole-warning-'+event+'-'+round+'-'+course.key.replace(/[^a-z0-9]/gi,'')+'-'+hole.label.replace(/[^a-z0-9]/gi,'');shape('path',{id:guideId,d:'M'+guidePoints.map(p=>p.join(',')).join(' L'),fill:'none',stroke:'none','pointer-events':'none'});
              minutes=shape('text',{'data-motion-key':'hole-wait-minutes:'+hole.label,'data-hole-wait-caused-minutes':hole.label,'data-warning-curve-offset':fraction,'text-anchor':'middle',style:'font:700 9px "Source Sans 3",sans-serif;fill:#0072b2;stroke:white;stroke-width:2.5px;paint-order:stroke;cursor:pointer'});const textPath=document.createElementNS(svg.namespaceURI,'textPath');textPath.setAttribute('href','#'+guideId);textPath.setAttribute('startOffset',fraction*100+'%');textPath.textContent=Math.floor(holeStats.caused)+'m';minutes.append(textPath);
            }else{const minutesX=right-3;minutes=shape('text',{'data-motion-key':'hole-wait-minutes:'+hole.label,'data-hole-wait-caused-minutes':hole.label,'data-warning-left':left,'data-warning-right':right,'data-warning-baseline':bottom,x:minutesX,y:bottom,'text-anchor':'end',style:'font:700 9px "Source Sans 3",sans-serif;fill:#0072b2;stroke:white;stroke-width:2.5px;paint-order:stroke;cursor:pointer'},Math.floor(holeStats.caused)+'m');}bindAnalysis(minutes,'hole',hole.label);
          }
          for(const target of [segment,label,waitBadge].filter(Boolean)){const title=document.createElementNS(svg.namespaceURI,'title');title.textContent=holeDetails(course,hole.label)+' · Avg playing: '+analysisMinutes(holeStats?.playMinutes)+' · Avg waiting: '+analysisMinutes(holeStats?.waitMinutes);target.append(title);target.setAttribute('aria-label',title.textContent);bindAnalysis(target,'hole',hole.label);}
          const holeIndex=course.holes.indexOf(hole),previousWidth=weight(course.holes[(holeIndex+course.holes.length-1)%course.holes.length])/total;
          const positions=queuePositions(groups,offset,width,previousWidth,course.shotgun,holeCapacity(course,hole.label));
          if(!course.shotgun&&holeIndex===0){const next=course.groups.filter(g=>g.waiting&&/^\d{1,2}:\d{2}/.test(g.tee||'')).sort((a,b)=>a.tee.localeCompare(b.tee)||a.key.localeCompare(b.key))[0];if(next){const start=point(0,false,wrapLinear);shape('line',{x1:start.x,y1:start.y-11,x2:start.x,y2:start.y+11,stroke:'white','stroke-width':2,'data-tee-queue-line':''});positions.push({group:next,t:0,dy:0,radius:6,onDeck:!positions.some(p=>p.onDeck),preTee:true});const queued=positions.filter(p=>p.t===0);queued.forEach((p,i)=>p.dy=((queued.length-1)/2-i)*14);}}
          const holeOffset=offset;
          positions.forEach(({group:g,t,dy,radius,onDeck,preTee})=>{const playing=!onDeck&&!preTee&&t>holeOffset;motionPosition={t,progress:g.positionProgress??Math.max(...g.players.map(p=>p.done||0))};let timing=timeOnHole(g,course,view.event,viewNow(),playing);const p=dotPoint(t,dy,course.shotgun,wrapLinear);if(dotMode==='division'){const anchor={x:p.x,y:p.y},placed=stackDivisionPill(divisionPillPositions,p.x,p.y,Math.max(16,dotInterior(g,dotMode).length*4.9+5),p.nx,p.ny);p.x=placed.x;p.y=placed.y;if(Math.hypot(p.x-anchor.x,p.y-anchor.y)>14)markers.push(shape('line',{'data-motion-key':'division-guide:'+g.key,'data-division-guide':'',x1:anchor.x,y1:anchor.y,x2:p.x,y2:p.y,stroke:'#a9bed6','stroke-width':1,'stroke-dasharray':'2 2','pointer-events':'none'}));}const dot=shape('circle',{'data-motion-key':'group:'+g.key,'data-course-tip':course.key,cx:p.x,cy:p.y,r:radius,stroke:'white',fill:color(groups.length,colorScheme),tabindex:0,role:'button','aria-label':g.players.map(v=>v.name).join(', ')+' — hole '+hole.label});
            let warningGlow=null,warningRing=null;
            const updateHoleClock=(initial=false)=>{
              timing=timeOnHole(g,course,view.event,viewNow(),playing);const detailAlert=groupTimeWarnings&&!timing.paused&&holeWarning(timing.minutes,groups.length>=4,colorScheme),alert=t>holeOffset&&!preTee?detailAlert:null;
              const updateNode=(node,key,attrs)=>{attrs={...attrs,'data-track-t':t,'data-track-progress':motionPosition?.progress??g.positionProgress??Math.max(...g.players.map(p=>p.done||0))};if(!node){if(initial){node=shape('ellipse',{'data-motion-key':key,...attrs});markers.push(node);}else{node=document.createElementNS(svg.namespaceURI,'ellipse');node.setAttribute('data-motion-key',key);dot.parentNode?.insertBefore(node,dot);}}for(const [k,v]of Object.entries(attrs))node.setAttribute(k,v);return node;};
              if(alert){warningGlow=updateNode(warningGlow,'hole-warning:'+g.key,{cx:p.x,cy:p.y,rx:10+alert.intensity*2,ry:10+alert.intensity*2,fill:'none',stroke:alert.color,'stroke-width':alert.white?7+alert.intensity*5:4+alert.intensity*3,opacity:alert.white?.6+alert.intensity*.4:.7+alert.intensity*.3,style:'filter:blur('+(alert.white?3.5+alert.intensity*3:2.5+alert.intensity*2.5)+'px)','pointer-events':'none','data-hole-warning':''});
                if(!alert.white)warningRing=updateNode(warningRing,'hole-warning-ring:'+g.key,{cx:p.x,cy:p.y,rx:11.5,ry:11.5,fill:'none',stroke:alert.color,'stroke-width':1.8+alert.intensity,'pointer-events':'none'});
              }else{warningGlow?.remove();warningRing?.remove();warningGlow=warningRing=null;}
              const value=[...tip.querySelectorAll('[data-hole-time-group]')].find(n=>n.dataset.holeTimeGroup===g.key);if(value){value.textContent=timing.text;value.style.cssText=detailAlert?'background:'+detailAlert.detailColor+';color:'+(detailAlert.ink||(detailAlert.intensity<.5?'#17314f':'white'))+';padding:1px 5px;border-radius:4px':'';}
            };
            updateHoleClock(true);clockUpdates.push(()=>{if(dot.isConnected)updateHoleClock();});
            if(smallGroup(g)){const x=p.x+4,y=p.y+2,flag=shape('path',{'data-motion-key':'small-group:'+g.key,'data-small-group-warning':smallGroup(g),x:p.x,y:p.y,d:`M${x} ${y+8}V${y}l8 2-8 3`,fill:'#fbbf24',stroke:'#17314f','stroke-width':1.2,'stroke-linejoin':'round','pointer-events':'none'});markers.push(flag);dot.setAttribute('aria-label',dot.getAttribute('aria-label')+' — Unusually small group: '+smallGroup(g)+(smallGroup(g)===1?' player':' players')+'; group data may be incomplete.');}
            const favoriteId=JSON.stringify([course.key,g.players.map(v=>String(v.resultId||v.name)).sort()]);
            dot.style.removeProperty('stroke');if(favorites.has(favoriteId)){dot.style.stroke='none';dot.getAnimations().forEach(a=>a.cancel());dot.setAttribute('fill','transparent');dot.setAttribute('stroke','transparent');dot.setAttribute('r','10');const halo=shape('ellipse',{'data-motion-key':'favorite-halo:'+g.key,cx:p.x,cy:p.y,rx:10,ry:10,fill:'none',stroke:darkMode?'#b7d4ff':'#17314f','stroke-width':4,opacity:darkMode?.38:.22,'pointer-events':'none'});markers.push(halo);const border=shape('ellipse',{'data-motion-key':'favorite-base:'+g.key,cx:p.x,cy:p.y,rx:8,ry:8,fill:'white',stroke:darkMode?'#b7d4ff':'#17314f','stroke-width':2,'pointer-events':'none','data-favorite-group':''});markers.push(border);const center=shape('ellipse',{'data-motion-key':'favorite:'+g.key,cx:p.x,cy:p.y,rx:5.5,ry:5.5,fill:color(groups.length,colorScheme),stroke:'white','stroke-width':1,'pointer-events':'none'});markers.push(center);}
            if(!pausedCourse&&highlightTopWaits&&topWaitRanks.has(g.key)){const rank=topWaitRanks.get(g.key);markers.push(shape('ellipse',{'data-motion-key':'wait-highlight-base:'+g.key,cx:p.x,cy:p.y,rx:11,ry:11,fill:'none',stroke:'white','stroke-width':4,'pointer-events':'none'}));markers.push(shape('ellipse',{'data-motion-key':'wait-highlight:'+g.key,'data-top-wait-rank':rank,cx:p.x,cy:p.y,rx:11,ry:11,fill:'none',stroke:'#7138a8','stroke-width':2,'stroke-dasharray':'3 2','pointer-events':'none'}));dot.setAttribute('aria-label',dot.getAttribute('aria-label')+' — Wait caused: '+waitingTotalText(waitingTotals.get(g.key)));const rankText=shape('text',{'data-motion-key':'wait-rank:'+g.key,x:p.x+10,y:p.y-9,'text-anchor':'middle',style:'font:700 9px "Source Sans 3",sans-serif;fill:#7138a8;stroke:white;stroke-width:2.5px;paint-order:stroke;pointer-events:none'},Math.floor(waitingTotals.get(g.key))+'m');markers.push(rankText);}
            dot.removeAttribute('data-on-deck');if(onDeck){dot.setAttribute('data-on-deck','');dot.setAttribute('aria-label',dot.getAttribute('aria-label')+' — On deck (estimated)');if(dotMode==='none'){const center=shape('ellipse',{'data-motion-key':'on-deck:'+g.key,cx:p.x,cy:p.y,rx:2,ry:2,fill:'white','pointer-events':'none','data-on-deck-center':''});markers.push(center);}}
            if(dotMode==='division'){const text=dotInterior(g,dotMode),width=Math.max(16,text.length*4.9+5),pill=shape('rect',{'data-motion-key':'division-pill:'+g.key,'data-division-pill':'',x:p.x-width/2,y:p.y-6,width,height:12,rx:6,fill:color(groups.length,colorScheme),stroke:favorites.has(favoriteId)?(darkMode?'#b7d4ff':'#17314f'):'white','stroke-width':favorites.has(favoriteId)?2.5:1.5,style:'cursor:pointer'});markers.push(pill);dot.style.fill='transparent';dot.style.stroke='transparent';for(const type of ['click','mouseenter','mousemove','mouseleave'])pill.addEventListener(type,e=>dot.dispatchEvent(new MouseEvent(type,{clientX:e.clientX,clientY:e.clientY})));}if(dotMode!=='none'){const text=dotInterior(g,dotMode),muted=t===holeOffset&&!onDeck&&!preTee,ink=(colorScheme==='pdga'?groups.length>=4:groups.length===3)?'#17314f':'white',number=shape('text',{'data-motion-key':(dotMode==='size'?'group-size:':'dot-interior:')+g.key,...(dotMode==='size'?{'data-group-size':''}:{}),'data-dot-interior':dotMode,'data-muted':String(muted),x:p.x,y:p.y,'text-anchor':'middle','dominant-baseline':'central','aria-hidden':'true',style:'font:700 '+(dotMode==='division'?7:dotFont(text))+'px "Source Sans 3",sans-serif;fill:'+ink+';opacity:'+(muted?.4:1)+';pointer-events:none;user-select:none'},text);setDotText(number,text);markers.push(number);}
            markers.push(dot);const show=e=>{if(pinned.has(course.key)&&pinned.get(course.key).key!==g.key)return;tip.dataset.shownGroup=g.key;showFinishLine(g);if(!pinned.has(course.key))return;ensureGroupPlaces(g).then(changed=>{if(changed&&dot.isConnected&&tip.dataset.shownGroup===g.key&&(pinned.get(course.key)?.key===g.key||!pinned.has(course.key)))show();}).catch(()=>{});if(!pinned.has(course.key)){const rect=dot.getBoundingClientRect();anchor=e&&Number.isFinite(e.clientX)?{x:e.clientX,y:e.clientY}:{x:rect.left+rect.width/2,y:rect.top};}const date=view.event.RoundsList?.[round]?.Date,used=g.calculationStart!==undefined?g.calculationStart:g.actualStart,recorded=Number.isFinite(used)?new Date(used).toISOString():null;const summary=groupSummary(g,hole.label);const details=`${summary.heading}\n${summary.layout?summary.layout+'\n':''}${g.shotgun?'Starting hole: '+g.start:'Tee time: '+(g.tee||'Not assigned')}${g.playerCreated?' · Scorecard group':''}\n${'Elapsed time: '+(groupElapsed(g,view.event,round,viewNow()))+(view.event.TimingBasis==='recorded'?' (recorded start)':'')}\nWait caused: ${waitingTotalText(waitingTotals.get(g.key))}${g.groupingBasis?'\nGroup membership estimated from closely matching original score-entry times.':''}\nLast score update: ${lastScoreUpdate(g,viewNow())}${g.estimatedPosition||scoringStale(g,viewNow(),{...view.event,delays:course.delays})?'\nScoring data is stale.':''}${g.estimatedPosition?'\nPosition estimated: '+(g.estimateReason||'Moved ahead after a following group caught up.')+' Last recorded group hole: '+g.recordedHole:''}\n${!playing?'Time waiting on tee':'Time on this hole'}: ${timing.text}${onDeck?'\nOn deck (estimated)':''}${g.throwProgress?'\nThrow tracking: '+g.throwProgress.zone+' · throw '+g.throwProgress.throwNumber+' (estimated position; '+g.throwProgress.trackedPlayers+'/'+g.throwProgress.totalPlayers+' players tracked)':''}${g.disagreement?'\nPlayer scores disagree on progress; showing the most advanced recorded scores.':''}\n`+summary.players.join('\n');const locked=pinned.has(course.key);if(locked)pinned.set(course.key,{key:g.key,text:details,anchor,holeTiming:timing,players:g.players.map((p,i)=>({inactive:!!p.inactive,roundTotal:p.roundTotal,recordedDnf:p.recordedDnf,name:p.name,division:p.division,place:p.place,tied:p.tied,resultId:p.resultId,line:summary.players[i],scoreToPar:p.scoreToPar,keeperStatus:historyAt===null?(!eventComplete(view.event)&&globalThis.PDGADnfReview?PDGADnfReview.statusFor(p,g,round):p.keeperStatus):null}))});displayTip(details,locked,g.players.map((p,i)=>({inactive:!!p.inactive,roundTotal:p.roundTotal,recordedDnf:p.recordedDnf,name:p.name,division:p.division,place:p.place,tied:p.tied,resultId:p.resultId,line:summary.players[i],scoreToPar:p.scoreToPar,keeperStatus:historyAt===null?(!eventComplete(view.event)&&globalThis.PDGADnfReview?PDGADnfReview.statusFor(p,g,round):p.keeperStatus):null})),{...timing,key:g.key,fullGroupSize:g.layoutGroupSize});};dot.style.cursor='pointer';dot.style.transition='stroke-width 120ms ease';dot.onmouseenter=dot.onfocus=e=>{dot.setAttribute('stroke-width','2.5');tip.hoverIndicator?.remove();const ring=document.createElementNS(svg.namespaceURI,'circle');for(const [key,value]of Object.entries({cx:p.x,cy:p.y,r:radius+3,fill:'none',stroke:'#fff','stroke-width':2.5,'pointer-events':'none','data-click-indicator':'',style:'filter:drop-shadow(0 0 1px #003462) drop-shadow(0 0 1px #003462)'}))ring.setAttribute(key,value);dot.ownerSVGElement?.append(ring);tip.hoverIndicator=ring;show(e);};dot.onmousemove=e=>{if(!pinned.has(course.key)){anchor={x:e.clientX,y:e.clientY};positionTip();}};dot.onclick=e=>{const rect=dot.getBoundingClientRect();anchor=e&&Number.isFinite(e.clientX)?{x:e.clientX,y:e.clientY}:anchor||{x:rect.left,y:rect.top};pinned.set(course.key,{key:g.key,text:'',anchor});show();persist();};dot.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();dot.onclick();}};dot.onmouseleave=dot.onblur=()=>{tip.hoverIndicator?.remove();tip.hoverIndicator=null;dot.setAttribute('stroke-width','1');if(!pinned.has(course.key))displayTip('',false);};if(pinned.get(course.key)?.key===g.key)show();motionPosition=null;});offset+=width;
        }
        let boundary=0;for(const hole of course.holes){const p=point(boundary,course.shotgun,wrapLinear);shape('line',{x1:p.x-p.nx*11,y1:p.y-p.ny*11,x2:p.x+p.nx*11,y2:p.y+p.ny*11,stroke:'white','stroke-width':2,'pointer-events':'none'});boundary+=weight(hole)/total;}for(const outline of svg.querySelectorAll('[data-motion-key^="hole-wait-base:"],[data-worst-hole-wait]'))svg.append(outline);for(const dot of markers)svg.append(dot);for(const minutes of svg.querySelectorAll('[data-hole-wait-caused-minutes]'))svg.append(minutes);for(const center of svg.querySelectorAll('[data-on-deck-center], [data-dot-interior]'))svg.append(center);
        // Labels remain on the outline's bottom edge. Resolve collisions along
        // that edge rather than moving the minutes down into empty space.
        const holeWarningLabels=[...svg.querySelectorAll('[data-hole-wait-caused-minutes]')],labelObstacles=[...svg.querySelectorAll('[data-hole-time],[data-hole-number],[data-motion-key^="wait-rank:"]')];
        for(const label of holeWarningLabels){const obstacles=[...labelObstacles,...holeWarningLabels.filter(n=>n!==label)],path=label.querySelector('textPath'),base=Number(path?label.dataset.warningCurveOffset:label.getAttribute('x')),left=Number(label.dataset.warningLeft),right=Number(label.dataset.warningRight);let placed=false;for(const size of [9]){label.style.fontSize=size+'px';for(const candidate of path?[base,.25,.35,.45,.55,.65,.75]:[base,base+4,base-4,base+8,base-8,base+12,base-12,base+16,base-16,base+20,base-20]){if(path)path.setAttribute('startOffset',candidate*100+'%');else{label.setAttribute('x',candidate);let a=label.getBBox();if(a.x<left+1)label.setAttribute('x',Number(label.getAttribute('x'))+left+1-a.x);a=label.getBBox();if(a.x+a.width>right-1)label.setAttribute('x',Number(label.getAttribute('x'))+right-1-a.x-a.width);}const a=label.getBBox(),collides=obstacles.some(n=>{const b=n.getBBox();return a.x<b.x+b.width+2&&a.x+a.width+2>b.x&&a.y<b.y+b.height+2&&a.y+a.height+2>b.y;});if(!collides){placed=true;break;}}if(placed)break;}}
        if(tip.finishMarker)svg.append(tip.finishMarker);
        svg.setAttribute('aria-label',course.name+' group positions; '+(course.shotgun||wrapLinear?'clockwise direction of play':'play from left to right'));
        function statusCount(kind,label,count,x,y){
          const badge=shape('g',{'data-status-count':kind,role:'img','aria-label':`${count} groups ${label.toLowerCase()}`});
          const numberGroup=shape('g',{'data-status-number':''});badge.append(numberGroup);
          const outline=shape('ellipse',{cx:x,cy:y,rx:10,ry:10,'data-status-fill':'','pointer-events':'all',fill:'none',stroke:'#9aa5b1','stroke-width':1});numberGroup.append(outline);
          numberGroup.append(shape('text',{x,y:y+1,'text-anchor':'middle','dominant-baseline':'middle',style:'font:500 11px "Source Sans 3",sans-serif;fill:#657487'},String(count)));
          badge.append(shape('text',{x,y:y+23,'text-anchor':'middle',style:'font:9px "Source Sans 3",sans-serif;fill:#6e7c8c'},label));

          glowCount(badge);
          bindStatus(badge,kind);
        }
        if(!course.shotgun)statusCount('not-started','Not started',waiting,wrapLinear?0:12,wrapLinear?40:45);
        if(!course.shotgun){
          statusCount('finished','Finished',finished,wrapLinear?0:588,wrapLinear?120:45);
          if(wrapLinear){
          const average=shape('g',{'data-average-play-time':'',role:'img','aria-label':'Average play time: '+averagePlayTime(course.groups)}),x=wrapLinear?0:300,y=wrapLinear?87:12;
          average.append(shape('rect',{x:x-25,y:y-15,width:50,height:30,rx:4,fill:'#f5f7fa',stroke:'#dae2ec','stroke-width':1}));
          average.append(shape('text',{x,y:y-3,'text-anchor':'middle',style:'font:9px "Source Sans 3",sans-serif;fill:#6e7c8c'},'Avg play'));
          average.append(shape('text',{x,y:y+10,'text-anchor':'middle',style:'font:9px "Source Sans 3",sans-serif;fill:#6e7c8c'},'time: '+averagePlayTime(course.groups)));
          }
        }
        for(const average of section.querySelectorAll('[data-average-play-time]')){bindAnalysis(average,'play');average.title='Timing analysis: play times, waiting, wait caused, and card sizes';}
        const groupWait=averageGroupWait(analysis),percentage=Number.isFinite(groupWait.percent)?groupWait.percent>0&&groupWait.percent<1?'<1%':Math.round(groupWait.percent)+'%':'—',avgGroupWait=make('span','Avg total wait/group: '+analysisMinutes(groupWait.minutes)+' · '+percentage);avgGroupWait.dataset.averageGroupWait='';avgGroupWait.style.cssText='flex:none;font:11px "Source Sans 3",sans-serif;color:inherit;white-space:nowrap';avgGroupWait.title='Average total tee waiting per started group with usable timing, including zero waits. Percentage = total waiting ÷ total elapsed round time for those same groups. In-progress groups use time so far; detected pauses are excluded. Click for group waiting totals, per-hole waiting analysis, and wait-caused rankings.';bindAnalysis(avgGroupWait,'wait');heading.insertBefore(avgGroupWait,heading.querySelector('[data-hide-course]'));heading.style.flexWrap='wrap';
        if(!unwrapped&&historyClock){const clock=shape('text',{x:course.shotgun?300:275,y:85,'text-anchor':'middle','data-history-clock':'','aria-label':'Historical time: '+historyClock,style:'font:600 18px "Source Sans 3",sans-serif;font-variant-numeric:tabular-nums;fill:var(--ai,#17314f);pointer-events:none'},historyClock);}
        if(!course.shotgun&&pending.length){const end=point(1,false,wrapLinear);shape('line',{x1:end.x,y1:end.y-11,x2:end.x,y2:end.y+11,stroke:'white','stroke-width':2,'data-finish-queue-line':''});pending.forEach((g,i)=>{const dot=shape('circle',{cx:end.x,cy:end.y+((pending.length-1)/2-i)*14,r:6,fill:'#d69b25',stroke:'white','data-pending-submission':g.key,'aria-label':g.players.map(p=>p.name).join(', ')+' — all holes scored; awaiting submission'});const title=document.createElementNS(svg.namespaceURI,'title');title.textContent='All holes scored — awaiting scorecard submission\n'+g.players.map(p=>p.name).join(', ');dot.append(title);bindStatus(dot,'pending');if(dotMode!=='none'){const label=shape('text',{...(dotMode==='size'?{'data-group-size':''}:{}),'data-dot-interior':dotMode,x:end.x,y:end.y+((pending.length-1)/2-i)*14,'text-anchor':'middle','dominant-baseline':'central',style:'font:700 '+dotFont(dotInterior(g,dotMode))+'px "Source Sans 3",sans-serif;fill:var(--ai,#17314f);pointer-events:none'},dotInterior(g,dotMode));setDotText(label,dotInterior(g,dotMode));}});}
        // Fit the visible shapes rather than reserving empty margins for queues
        // that may not exist. Keep a small gutter around labels and count circles.
        const bounds=svg.getBBox(),gutter=3;
        svg.setAttribute('viewBox',`${bounds.x-gutter} ${bounds.y-gutter} ${bounds.width+gutter*2} ${bounds.height+gutter*2}`);
        if(previous){
          if(animateUpdates)for(const old of oldNodes.values())if(old.tagName==='circle'){old.removeAttribute('data-motion-key');old.removeAttribute('tabindex');old.setAttribute('aria-hidden','true');old.style.pointerEvents='none';svg.append(old);old.animate([{opacity:1},{opacity:0}],{duration:900,easing:'ease-out'}).finished.then(()=>old.remove()).catch(()=>old.remove());}
          for(const attr of [...svg.attributes])previous.setAttribute(attr.name,attr.value);
          previous.replaceChildren(...svg.childNodes);svg.replaceWith(previous);
        }
        // Start motion only after all nodes are in their final layer order.
        for(const motion of motionFrames)motion.node.animate(motion.frames,{duration:900,easing:'ease-out'});
        if(embedded||visibleCourses().length>1)drawCourseHistory(section,data.model.courses.find(c=>c.key===course.key)||sourceCourse);
        if(pinned.has(course.key)&&!tip.textContent)displayTip(pinned.get(course.key).text,true);
        for(const kind of ['not-started','finished','on-course'])showStatus(kind);
        for(const [id,state]of pinned)if(id.startsWith('analysis:'+course.key+':'))showAnalysis(state.analysis,state.hole,true,state.anchor);
      }
      if(hidden.size)button(`Restore hidden courses (${hidden.size})`,main,()=>{hidden.clear();persist();draw();if(lightweightEvent===event){if(busy){reloadVisible=true;abort?.abort();}else read(true,true,false,true);}});
      if(!view.model.courses.length)make('p',hidden.size?'All courses are hidden.':'No course/group data is available for this round yet.',main);
      const footer=make('footer','',panel);footer.style.cssText='display:flex;align-items:center;flex-wrap:wrap;gap:6px;white-space:nowrap';
      const legend=make('span',(historyAt===null?`Updated ${view.updated||'—'}`:(view.event.Reconstructed?'Estimated ':'Observed ')+new Intl.DateTimeFormat('en-US',{timeZone:view.event.TimeZone||'UTC',hour:'numeric',minute:'2-digit'}).format(new Date(view.observedAt??historyAt)))+' · ',footer);legend.style.cssText='flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis';
      for(const [count,label]of [[1,'1–2'],[3,'3'],[4,'4+ groups']]){const swatch=make('span','',legend);swatch.style.cssText=`display:inline-block;width:8px;height:8px;border-radius:50%;background:${color(count,colorScheme)};margin:0 3px 0 4px`;legend.append(document.createTextNode(label));}
      if(view.model.unplaced.length){const missing=make('span',`${view.model.unplaced.length} without a scorecard`,footer);missing.dataset.withoutScorecard='';missing.style.cssText='flex:none;color:#7a8592;font-size:10px';missing.title='Players without a recorded card for this round. They may not be participating, assigned, or started yet.';}
      const accessibleLabel=make('label','',footer);accessibleLabel.style.cssText='display:inline-flex;align-items:center;gap:3px;flex:none;font-size:10px;padding-right:12px;cursor:pointer';
      const palette=make('select','',accessibleLabel);palette.setAttribute('aria-label','Color scheme');palette.title='Course congestion colors: low, medium, high. PDGA uses blue, green, and chartreuse for the longest waits.';palette.style.cssText='font:inherit;padding:2px 4px;max-width:145px';
      for(const [value,label]of [['pdga','PDGA color scheme'],['stoplight','Stoplight'],['accessible','Accessible']]){const option=make('option',label,palette);option.value=value;}palette.value=colorScheme;
      palette.onchange=()=>{colorScheme=palette.value;accessibleColors=colorScheme==='accessible';palette.blur();api.storage.local.set({courseTrackerColorScheme:colorScheme,courseTrackerAccessibleColors:accessibleColors}).catch(()=>{});draw();};
      const accessible={style:{cssText:'width:11px;height:11px;margin:0'}};
      const darkLabel=make('label','',footer);darkLabel.style.cssText=accessibleLabel.style.cssText;const darkToggle=make('input','',darkLabel);darkToggle.type='checkbox';darkToggle.checked=darkMode;darkToggle.setAttribute('aria-label','Dark mode');darkToggle.style.cssText=accessible.style.cssText;darkLabel.append(document.createTextNode('Dark mode'));darkToggle.onchange=()=>{darkMode=darkToggle.checked;host.toggleAttribute('data-dark',darkMode);api.storage.local.set({courseTrackerDarkMode:darkMode}).catch(()=>{});draw();};
      const interiorLabel=make('label','Dot interior ',footer);interiorLabel.style.cssText=accessibleLabel.style.cssText;interiorLabel.title='Mixed divisions use compact labels such as MP* or *PO; juniors count as amateurs for mixed labels. Groups behind the on-deck card have muted labels.';const interior=make('select','',interiorLabel);interior.setAttribute('aria-label','Dot interior');for(const [value,label]of [['none','None'],['size','Group size'],['remaining','Holes remaining'],['division','Division']]){const option=make('option',label,interior);option.value=value;}interior.value=dotMode;interior.onchange=()=>{dotMode=interior.value;interior.blur();api.storage.local.set({courseTrackerDotInterior:dotMode,courseTrackerGroupSize:dotMode==='size'}).catch(()=>{});draw();};
      const topWaitLabel=make('label','',footer);topWaitLabel.style.cssText=accessibleLabel.style.cssText;topWaitLabel.title='Highlight the three on-course groups with the highest Wait caused totals on each course, at least one card-minute per completed hole (minimum one card-minute). Dashed purple rings and minute labels are separate from congestion colors and favorites. History uses the selected time.';const topWaitToggle=make('input','',topWaitLabel);topWaitToggle.type='checkbox';topWaitToggle.checked=highlightTopWaits;topWaitToggle.setAttribute('aria-label','Highlight top waits');topWaitToggle.style.cssText=accessible.style.cssText;topWaitLabel.append(document.createTextNode('Highlight top waits'));topWaitToggle.onchange=()=>{highlightTopWaits=topWaitToggle.checked;api.storage.local.set({courseTrackerHighlightTopWaits:highlightTopWaits}).catch(()=>{});draw();};
      const holeTimesLabel=make('label','',footer);holeTimesLabel.style.cssText=accessibleLabel.style.cssText;holeTimesLabel.title='Show average time spent playing the hole, excluding tee waiting, opposite each hole number. Warning glows and outlines are controlled separately.';const holeTimes=make('input','',holeTimesLabel);holeTimes.type='checkbox';holeTimes.checked=showHoleTimes;holeTimes.setAttribute('aria-label','Hole times');holeTimes.style.cssText=accessible.style.cssText;holeTimesLabel.append(document.createTextNode('Hole times'));holeTimes.onchange=()=>{showHoleTimes=holeTimes.checked;api.storage.local.set({courseTrackerShowHoleTimes:showHoleTimes}).catch(()=>{});draw();};
      const holeWarningLabel=make('label','',footer);holeWarningLabel.style.cssText=accessibleLabel.style.cssText;holeWarningLabel.title='Blue dashed outlines mark up to three holes with more than 15 card-minutes of wait caused. Independent of group warning glows and hole time labels.';const holeWarnings=make('input','',holeWarningLabel);holeWarnings.type='checkbox';holeWarnings.checked=holeWaitWarnings;holeWarnings.setAttribute('aria-label','Hole wait warnings');holeWarnings.style.cssText=accessible.style.cssText;holeWarningLabel.append(document.createTextNode('Hole wait warnings'));holeWarnings.onchange=()=>{holeWaitWarnings=holeWarnings.checked;api.storage.local.set({courseTrackerHoleWaitWarnings:holeWaitWarnings}).catch(()=>{});draw();};
      const warningLabel=make('label','',footer);warningLabel.style.cssText=accessibleLabel.style.cssText;warningLabel.title='Show warning glows on playing groups from 15 minutes, strongest at 20 minutes, plus warning colors in group details. Independent of hole warning outlines.';
      const warnings=make('input','',warningLabel);warnings.type='checkbox';warnings.checked=groupTimeWarnings;warnings.setAttribute('aria-label','Group time warnings');warnings.style.cssText=accessible.style.cssText;warningLabel.append(document.createTextNode('Group time warnings'));
      warnings.onchange=()=>{groupTimeWarnings=warnings.checked;api.storage.local.set({courseTrackerGroupTimeWarnings:groupTimeWarnings}).catch(()=>{});draw();};
      footer.title=view.event.CurrentProgressOnly?'Current scores from paced division feeds. Earlier hole timestamps are unavailable; history can replay local observations only.':'Estimated next hole from recorded scores, not GPS. PDGA may cache data. Elapsed times use the event time zone; recorded scores can lag play.';
      for(const target of main.querySelectorAll('[data-course-tip]')){target.setAttribute('title','Click for details');for(const title of target.querySelectorAll('title'))title.textContent='Click for details';}updatePlayerSearch();if(searchFocused){playerSearchInput.focus({preventScroll:true});try{playerSearchInput.setSelectionRange(...searchSelection);}catch{}}drawHistory();main.style.paddingBottom='8px';main.scrollTop=scrollTop;
      if(!options.popup&&!embedded&&view.model.courses.length&&(fitRoundPending||(historyExpanded&&!fittedHistoryExpanded))){
        panel.dataset.userSized='';panel.style.height='auto';main.style.maxHeight='none';
        const height=Math.min(innerHeight-24,Math.max(120,panel.scrollHeight+2));
        panel.style.height=height+'px';panelSize={width:panel.style.width||panel.getBoundingClientRect().width+'px',height:panel.style.height};
        if(host.style.top){host.style.top=Math.max(12,Math.min(parseFloat(host.style.top)||12,innerHeight-height-12))+'px';}
        fitRoundPending=false;persist();
      }
      fittedHistoryExpanded=historyExpanded;
    }
    async function read(manual=false,loadHistory=false,enterHistory=loadHistory,reuseFeed=false){
      if(manual&&data?.model?.courses.length)loadHistory=true;
      if(busy||!opened||stopped||Date.now()<cooldownUntil||(!manual&&Date.now()<nextReadAt))return;busy=true;progress='';readFraction=0;abort=new AbortController();const requestedEvent=event,requestedRound=round;draw();
      try{
        const cachedFeed=reuseFeed&&eventFeed?.event===requestedEvent&&Date.now()-eventFeed.time<300000?eventFeed:null;const overview=cachedFeed?.overview||await json(`/api/v1/feat/tournament/${requestedEvent}/overview`);
        if(String(overview?.tournId)!==requestedEvent)throw Error('The event-wide API response could not be verified.');
        if(!Array.isArray(overview.liveRounds)||!overview.liveRounds.length)overview.liveRounds=await json(`/api/v1/live-tournaments/${requestedEvent}/live-rounds`);
        if(!Array.isArray(overview.liveLayouts)||!overview.liveLayouts.length||overview.liveLayouts.some(l=>!Array.isArray(l.liveLayoutDetails)||!l.liveLayoutDetails.length))overview.liveLayouts=await json(`/api/v1/live-tournaments/${requestedEvent}/live-layouts?include=LiveLayoutDetails`);
        overview.timeZone=resolveTimeZone(overview);
        const eventInfo={TournamentId:requestedEvent,Name:clean(overview.officialName||overview.liveTournament?.tournamentName),EndDate:overview.endDate,TimeZone:overview.timeZone,Status:overview.status||overview.liveTournament?.status};
        if(!eventComplete(eventInfo)){
          if(statusInfo?.event!==requestedEvent||Date.now()-statusInfo.time>=300000){const state=await json(`/api/v1/live-tournaments/${requestedEvent}`);if(String(state?.tournId)!==requestedEvent)throw Error('The event status response could not be verified.');statusInfo={event:requestedEvent,time:Date.now(),status:state.status};}
          eventInfo.Status=statusInfo.status;
        }
        if(eventComplete(eventInfo)&&!loadHistory&&!options.publicOnly){
          if(event!==requestedEvent||abort.signal.aborted)throw new DOMException('Stopped','AbortError');
          round=round||new URL(pageAddress()).searchParams.get('round')||'1';data={...(data||{}),event:{...data?.event,...eventInfo,RoundsList:Object.fromEntries([...new Set((overview.liveRounds||[]).map(r=>Number(r.round)))].sort((a,b)=>a-b).map(n=>[n,{Number:n,Label:n===12?'Finals':n===11?'Semifinals':n===13?'Playoff':'Round '+n}]))},model:data?.model||{courses:[],unplaced:[]},error:'',updated:new Date().toLocaleTimeString()};savedAt=Date.now();persist();await api.storage.local.set({courseTrackerSnapshot:{timingVersion,event,round,savedAt,data:pack(data),statusInfo}}).catch(()=>{});return;
        }
        let results=cachedFeed?.results,currentOnly=options.publicOnly||cachedFeed?.currentOnly||lightweightEvent===requestedEvent,currentPools=null;const unavailableFeeds=[];
        const lightResults=async()=>{if(options.publicOnly)return json(`/api/v1/live-tournaments/${requestedEvent}/live-results`);try{return await json(`/api/v1/live-tournaments/${requestedEvent}/live-results?include=LiveScores.LiveScorecard`);}catch(error){if(!/HTTP (?:500|422)\b/.test(error.message)||abort.signal.aborted)throw error;return await json(`/api/v1/live-tournaments/${requestedEvent}/live-results`);}};
        if(!results){if(currentOnly)results=await lightResults();
          else try{results=await json(`/api/v1/live-tournaments/${requestedEvent}/live-results?include=LiveScores.LiveHoleScores,LiveScores.LiveScorecard${loadHistory&&eventComplete(eventInfo)?"":",LiveScores.LiveScoreThrows"}`);}
          catch(error){if(!/HTTP (?:500|422)\b/.test(error.message)||abort.signal.aborted)throw error;try{results=await json(`/api/v1/live-tournaments/${requestedEvent}/live-results?include=LiveScores.LiveHoleScores,LiveScores.LiveScorecard`);}catch(second){if(!/HTTP (?:500|422)\b/.test(second.message)||abort.signal.aborted)throw second;currentOnly=true;lightweightEvent=requestedEvent;results=await lightResults();}}
        }
        if(event!==requestedEvent||abort.signal.aborted)throw new DOMException('Stopped','AbortError');
        if(autoRoundPending&&!loadHistory&&!eventComplete(eventInfo)){
          const active=activeRound(overview,results);
          if(active&&active!==round){round=active;historyAt=null;historyExpanded=false;historyPlaying=false;hidden.clear();pinned.clear();rosterEvidence=[];assignmentCache=[];}
          autoRoundPending=false;
        }
        if(!round){
          const scored=new Set((Array.isArray(results)?results:[]).flatMap(p=>(p.liveScores||[]).filter(s=>!s.removedFromScorecard&&!s.liveScorecard?.deletedAt).map(s=>String(s.roundId))));
          const played=(overview.liveRounds||[]).filter(r=>scored.has(String(r.roundId))).map(r=>Number(r.round));
          round=String(new URL(pageAddress()).searchParams.get('round')||Math.max(0,...played)||Math.min(...(overview.liveRounds||[]).map(r=>Number(r.round)))||1);
        }
        if(currentOnly){currentPools=cachedFeed?.round===round&&cachedFeed.visibility===[...hidden].sort().join('|')?cachedFeed.currentPools:null;if(!currentPools){currentPools=[];const registered=new Set(results.map(p=>p.division)),divisions=visibleDivisions(overview,round,hidden).filter(d=>registered.has(d));for(let i=0;i<divisions.length;i++){const division=divisions[i];readFraction=i/divisions.length;if(!visibleDivisions(overview,round,hidden).includes(division))continue;if(!/^[A-Z0-9]+$/.test(division))throw Error('Unrecognized scoring division.');progress='Reading current scores: '+division+' ('+(i+1)+'/'+divisions.length+')';draw();let payload;try{payload=await json(`/apps/tournament/live-api/live_results_fetch_round?TournID=${requestedEvent}&Division=${encodeURIComponent(division)}&Round=${round}`);}catch(error){if(!/HTTP 404\b/.test(error.message)||abort.signal.aborted)throw error;unavailableFeeds.push(division);readFraction=(i+1)/divisions.length;continue;}const pools=Array.isArray(payload.data)?payload.data:[payload.data];for(const pool of pools){if(!pool||pool.division!==division||!Array.isArray(pool.scores))throw Error('Current division scores could not be verified.');currentPools.push(pool);}readFraction=(i+1)/divisions.length;const bar=root.querySelector('[data-refresh-bar]');if(bar){bar.style.width=(readFraction*100)+'%';bar.setAttribute('aria-valuenow',String(Math.round(readFraction*100)));}}}}
        eventFeed={event:requestedEvent,overview,results,currentOnly,currentPools,round,visibility:[...hidden].sort().join('|'),time:cachedFeed?.time??Date.now()};
        // Supplement missing scores only; recorded PDGA scores/timestamps stay authoritative.
        let tjingWarning='';
        if(api.runtime?.sendMessage&&globalThis.PDGATjing){
          const visible=visibleDivisions(overview,round,hidden),ids=new Set(overview.liveRounds.filter(r=>String(r.round)===round).map(r=>String(r.roundId)));
          const missing=visible.filter(d=>results.some(p=>p.division===d&&!(p.liveScores||[]).some(s=>ids.has(String(s.roundId))&&(s.liveHoleScores||[]).some(h=>Number(h.score)>0))));
          if(missing.length)try{const reply=await api.runtime.sendMessage({type:'tjing-scores',event:requestedEvent,round:Number(round),divisions:missing});if(reply?.ok&&reply.data){results=PDGATjing.enrich(overview,results,reply.data);tjingWarning=(reply.data.source||'Supplementary')+' scores: historical movement and wait estimates require recorded score timestamps.';}}catch{/* Existing PDGA data remains available if the public supplementary feed fails. */}
        }
        rosterEvidence=rosterEvidence.filter(v=>v.event===requestedEvent&&v.round===round&&Date.now()-v.time<300000);
        assignmentCache=assignmentCache.filter(v=>v.event===requestedEvent&&v.round===round&&Date.now()-v.time<300000);
        const roundIds=new Set(overview.liveRounds.filter(r=>String(r.round)===round).map(r=>String(r.roundId)));
        const hasRoundCards=results.some(p=>(p.liveScores||[]).some(s=>roundIds.has(String(s.roundId))&&!s.removedFromScorecard&&s.liveScorecard&&!s.liveScorecard.deletedAt));
        // Paint API positions before supplementary schedule/TM requests. Do not
        // save provisional groupings into history; the verified pass does that.
        const publishTrack=parsed=>{
          if(stopped||abort.signal.aborted||event!==requestedEvent||(requestedRound&&round!==requestedRound))return false;
          data=observeThrowPlay({...parsed,event:{...parsed.event,...eventInfo,TimeZone:parsed.event.TimeZone},error:'',updated:new Date().toLocaleTimeString()},data);draw();return true;
        };
        readFraction=1;
        const initialCards=[...new Map(rosterEvidence.flatMap(v=>v.cards).map(card=>[String(card.id),card])).values()];
        const initial=currentOnly?currentProgress(overview,results,currentPools,requestedEvent,round,hidden,initialCards):bulk(overview,results,requestedEvent,round,initialCards,assignmentCache.flatMap(v=>v.entries));
        if(publishTrack(initial))await new Promise(resolve=>setTimeout(resolve,0));
        const path=`/apps/tournament/manager/${requestedEvent}/round_scorecards`,current=new URL(pageAddress());
        if(current.pathname===path&&current.searchParams.get('round')===round){
          try{const page=PDGAPlayTimes.parse(document.documentElement.outerHTML,current.href,requestedEvent,round);const division=current.searchParams.get('division')||'';rosterEvidence=rosterEvidence.filter(v=>v.division!==division);rosterEvidence.push({event:requestedEvent,round,division,time:Date.now(),cards:page.cards});}catch{}
        }
        const rosterCards=()=>[...new Map(rosterEvidence.flatMap(v=>v.cards).map(card=>[String(card.id),card])).values()];
        const build=()=>currentOnly?currentProgress(overview,results,currentPools,requestedEvent,round,hidden,rosterCards()):bulk(overview,results,requestedEvent,round,rosterCards(),assignmentCache.flatMap(v=>v.entries));let parsed=build();
        // Tiny physical cards must be checked against TM immediately, regardless
        // of heuristic membership, before lower-priority schedule/keeper reads.
        // Only displayed tracks contribute divisions; no two-division cap here.
        const tinyDivisions=new Set();for(const course of layoutTracks(parsed.model.courses,splitByLayout)){if(hidden.has(course.key)||hidden.has(course.sourceCourseKey))continue;for(const group of course.groups){const full=parsed.model.courses.flatMap(c=>c.groups).find(g=>g.key===group.key)||group;if(full.players.length<=2)for(const player of group.players)if(player.division)tinyDivisions.add(player.division);}}
        for(const division of tinyDivisions){
          const cached=rosterEvidence.filter(v=>v.division===division).sort((a,b)=>b.time-a.time)[0];if(cached&&!manual&&Date.now()-cached.time<60000)continue;
          if(!layoutTracks(parsed.model.courses,splitByLayout).some(c=>!hidden.has(c.key)&&!hidden.has(c.sourceCourseKey)&&c.groups.some(g=>g.players.some(p=>p.division===division))))continue;
          try{const response=await request(`https://www.pdga.com${path}?division=${encodeURIComponent(division)}&round=${round}`),page=PDGAPlayTimes.parse(response.html,response.url,requestedEvent,round,overview.timeZone);rosterEvidence=rosterEvidence.filter(v=>v.division!==division);rosterEvidence.push({event:requestedEvent,round,division,time:Date.now(),cards:page.cards});}
          catch(e){if(abort.signal.aborted||rateLimited(e))throw e;rosterEvidence=rosterEvidence.filter(v=>v.division!==division);rosterEvidence.push({event:requestedEvent,round,division,time:Date.now(),cards:[],unavailable:true});}
          parsed=build();publishTrack(parsed);
        }
        const needed=new Set();for(const course of layoutTracks(parsed.model.courses,splitByLayout)){if(hidden.has(course.key)||hidden.has(course.sourceCourseKey))continue;const slots=new Map();for(const group of course.groups){if(group.players.length<=2||!group.rosterConfirmed)for(const p of group.players)needed.add(p.division);if(!group.tee)continue;const key=JSON.stringify([group.tee,group.start]);if(!slots.has(key))slots.set(key,[]);slots.get(key).push(group);}for(const groups of slots.values())if(groups.length>1&&groups.some(g=>!g.rosterConfirmed))for(const group of groups)for(const p of group.players)needed.add(p.division);}

        if(needed.size){
          const cached=rosterEvidence.find(v=>v.division==='*'||v.division===''),fresh=cached&&!manual&&Date.now()-cached.time<(cached.unavailable?300000:60000);let access=!!cached&&!cached.unavailable;
          if(!fresh&&!hidden.size){try{const response=await request(`https://www.pdga.com${path}?round=${round}&division=`),page=PDGAPlayTimes.parse(response.html,response.url,requestedEvent,round,overview.timeZone);rosterEvidence=rosterEvidence.filter(v=>v.division!=='*');rosterEvidence.push({event:requestedEvent,round,division:'*',time:Date.now(),cards:page.cards});access=true;}catch(e){if(abort.signal.aborted||rateLimited(e))throw e;rosterEvidence=rosterEvidence.filter(v=>v.division!=='*');rosterEvidence.push({event:requestedEvent,round,division:'*',time:Date.now(),cards:[],unavailable:true});access=false;}}
          parsed=build();let reads=0;for(const division of needed){if(!division||tinyDivisions.has(division)||reads>=2)continue;const unresolved=layoutTracks(parsed.model.courses,splitByLayout).filter(c=>!hidden.has(c.key)&&!hidden.has(c.sourceCourseKey)).some(c=>c.groups.some(g=>(!g.rosterConfirmed||g.players.length<=2)&&g.players.some(p=>p.division===division)));if(!unresolved)continue;const cachedDivision=rosterEvidence.find(v=>v.division===division);if(cachedDivision&&!manual&&Date.now()-cachedDivision.time<300000)continue;reads++;try{const response=await request(`https://www.pdga.com${path}?division=${encodeURIComponent(division)}&round=${round}`),page=PDGAPlayTimes.parse(response.html,response.url,requestedEvent,round,overview.timeZone);rosterEvidence=rosterEvidence.filter(v=>v.division!==division);rosterEvidence.push({event:requestedEvent,round,division,time:Date.now(),cards:page.cards});}catch(e){if(abort.signal.aborted||rateLimited(e))throw e;rosterEvidence=rosterEvidence.filter(v=>v.division!==division);rosterEvidence.push({event:requestedEvent,round,division,time:Date.now(),cards:[],unavailable:true});}parsed=build();}
        }
        publishTrack(parsed);
        const missingDivisions=!currentOnly&&hasRoundCards&&!eventComplete(eventInfo)?[...new Set(results.filter(p=>!p.dnf&&!p.liveScores.some(s=>roundIds.has(String(s.roundId))&&!s.removedFromScorecard&&s.liveScorecard&&!s.liveScorecard.deletedAt)).map(p=>p.division))].filter(division=>visibleDivisions(overview,round,hidden).includes(division)):[];
        let scheduleWarning=unavailableFeeds.length?'Round '+round+' scores are unavailable for '+unavailableFeeds.join(', ')+'. Other available divisions are shown.':'';
        for(const division of missingDivisions){if(assignmentCache.some(v=>v.division===division))continue;try{
          const schedule=await json(`/api/v1/feat/live-tournaments/${requestedEvent}/event-division-results/${encodeURIComponent(division)}`);
          if(String(schedule.tournament?.tournId)!==requestedEvent||!Array.isArray(schedule.results))throw Error('Scheduled group assignments could not be verified.');
          assignmentCache.push({event:requestedEvent,round,division,time:Date.now(),entries:schedule.results});
          }catch(error){if(abort.signal.aborted||rateLimited(error))throw error;scheduleWarning='Some scheduled groups could not be read; Not started may be incomplete.';}
        }
        if(missingDivisions.length){parsed=build();publishTrack(parsed);}
        const keeperTracks=()=>layoutTracks(parsed.model.courses,splitByLayout).filter(c=>!hidden.has(c.key)&&!hidden.has(c.sourceCourseKey));
        const keeperDivisions=new Set();if(!eventComplete(parsed.event))for(const course of keeperTracks())for(const group of course.groups)if(!group.finished&&!group.pendingSubmission&&group.players.some(p=>p.started))for(const p of group.players)keeperDivisions.add(p.division);
        let keeperReads=0;for(const division of keeperDivisions){
          if(!division||keeperReads>=2)continue;
          const cached=rosterEvidence.filter(v=>v.division===division||v.division==='*'||v.division==='').sort((a,b)=>b.time-a.time)[0];
          const covered=cached&&(cached.division===division||keeperTracks().flatMap(c=>c.groups).filter(g=>g.players.some(p=>p.division===division)&&!g.finished&&!g.pendingSubmission).every(g=>[...liveKeeperStatus(g,cached.cards,true).values()].some(Boolean)));
          if(cached&&(cached.unavailable||covered)&&Date.now()-cached.time<(cached.unavailable?300000:60000))continue;
          keeperReads++;try{const response=await request(`https://www.pdga.com${path}?division=${encodeURIComponent(division)}&round=${round}`),page=PDGAPlayTimes.parse(response.html,response.url,requestedEvent,round,overview.timeZone);rosterEvidence=rosterEvidence.filter(v=>v.division!==division);rosterEvidence.push({event:requestedEvent,round,division,time:Date.now(),cards:page.cards});}
          catch(e){if(abort.signal.aborted||rateLimited(e))throw e;rosterEvidence=rosterEvidence.filter(v=>v.division!==division);rosterEvidence.push({event:requestedEvent,round,division,time:Date.now(),cards:[],unavailable:true});break;}
        }
        if(keeperReads)parsed=build();
        if(!eventComplete(parsed.event))for(const course of keeperTracks())for(const group of course.groups)if(!group.finished&&!group.pendingSubmission&&group.players.some(p=>p.started)){
          for(const p of group.players){const page=rosterEvidence.filter(v=>(v.division===p.division||v.division==='*'||v.division==='')&&Date.now()-v.time<120000).sort((a,b)=>b.time-a.time)[0];if(!page||page.unavailable)continue;
            const fullGroup=parsed.model.courses.flatMap(c=>c.groups).find(g=>g.key===group.key)||group,status=liveKeeperStatus(fullGroup,page.cards,true).get(nameKey(p.name));p.keeperStatus=status;
          }
          fillKeeperUnknowns(group);
        }
        if(!eventComplete(parsed.event)&&globalThis.PDGADnfReview){
          const divisions=new Set(keeperTracks().flatMap(c=>PDGADnfReview.detectCourse(c,round)).map(p=>p.division));
          for(const division of divisions){
            const cached=assignmentCache.find(v=>v.division===division);
            if(cached&&!manual&&Date.now()-cached.time<60000)continue;
            try{const payload=await json(`/api/v1/feat/live-tournaments/${requestedEvent}/event-division-results/${encodeURIComponent(division)}`);
              if(String(payload.tournament?.tournId)!==requestedEvent||!Array.isArray(payload.results))continue;
              assignmentCache=assignmentCache.filter(v=>v.division!==division);assignmentCache.push({event:requestedEvent,round,division,time:Date.now(),entries:payload.results});
            }catch(error){if(abort.signal.aborted||rateLimited(error))throw error;}
          }
          applyRecordedDnfs(parsed.model,assignmentCache.flatMap(v=>v.entries),round);
        }
        if(event===requestedEvent&&(!requestedRound||round===requestedRound)){
          data=observeThrowPlay({...parsed,event:{...parsed.event,...eventInfo,TimeZone:parsed.event.TimeZone},error:[scheduleWarning,tjingWarning].filter(Boolean).join(' '),updated:new Date().toLocaleTimeString()},data);savedAt=Date.now();
          const previous=historyStore.entries.find(h=>h.event===event&&h.round===round),captured=captureHistory(previous,data,event,round,savedAt);historyStore=trimHistory({entries:[...historyStore.entries.filter(h=>h.event!==event||h.round!==round),captured]});
          if(loadHistory){if(enterHistory){if(embedded){historyAt=null;historyPlaying=false;for(const course of data.model.courses){const r=courseReplay(course);r.state.expanded=true;r.state.at=hasRoundHistory(r.current,r.record)?r.bounds.start:null;}}else{historyExpanded=true;historyAt=hasRoundHistory(data,captured)?masterBounds().start:null;applyMasterTime();}}data.historyUnavailable=!hasRoundHistory(data,captured);}
          await api.storage.local.set({courseTrackerHistory:historyStore,courseTrackerSnapshot:{timingVersion,event,round,savedAt,data:pack(data),rosterEvidence,statusInfo,assignmentCache}}).catch(()=>{});
        }persist();
      }catch(e){if(e.name!=='AbortError'&&event===requestedEvent&&(!requestedRound||round===requestedRound)){
        if(rateLimited(e)){const minutes=Number(e.message.match(/Try again in (\d+) minute/)?.[1])||2;nextReadAt=cooldownUntil=Date.now()+Math.max(120000,minutes*60000);api.storage.local.set({courseTrackerCooldown:cooldownUntil}).catch(()=>{});}
        data={...(data||{}),event:data?.event||{},model:data?.model||{courses:[],unplaced:[]},error:rateLimited(e)?'PDGA is temporarily limiting requests. Keeping the last display; retrying after a cooldown.':e.message};
      }}
      finally{busy=false;progress='';nextReadAt=Math.max(nextReadAt,Date.now()+60000);if(!stopped){draw();const visibleReload=reloadVisible;reloadVisible=false;if(opened&&event&&(visibleReload||event!==requestedEvent||(requestedRound&&round!==requestedRound)))read(true,visibleReload||round!==requestedRound,false,visibleReload||round!==requestedRound);}}
    }
    async function refresh(){const next=context(pageAddress());if(next!==event){abort?.abort();event=next;data=null;round='';coursePlayback.clear();courseReplayCache.clear();courseAnalysisCache.clear();if(playbackDrawTimer!==null){clearTimeout(playbackDrawTimer);playbackDrawTimer=null;}for(const box of courseHistoryNodes.values())box.remove();courseHistoryNodes.clear();historyAt=null;historyPlaying=false;hidden.clear();pinned.clear();favorites.clear();assignmentCache=[];}if(!next){sizeObserver?.disconnect();root.querySelectorAll('article,button.launch').forEach(n=>n.remove());return;}draw();if(opened&&!data&&!busy)read();}
    const changed=(changes,area)=>{if(area==='local'&&changes.courseTrackerDarkMode&&darkMode!==(changes.courseTrackerDarkMode.newValue===true)){darkMode=changes.courseTrackerDarkMode.newValue===true;host.toggleAttribute('data-dark',darkMode);draw();}if(area==='local'&&(changes.courseTrackerColorScheme||changes.courseTrackerAccessibleColors)){const selected=changes.courseTrackerColorScheme?.newValue,next=['pdga','stoplight','accessible'].includes(selected)?selected:changes.courseTrackerAccessibleColors?.newValue===true?'accessible':changes.courseTrackerAccessibleColors?'stoplight':colorScheme;if(next!==colorScheme){colorScheme=next;accessibleColors=next==='accessible';draw();}}if(area==='local'&&['none','size','remaining','division'].includes(changes.courseTrackerDotInterior?.newValue)&&dotMode!==changes.courseTrackerDotInterior.newValue){dotMode=changes.courseTrackerDotInterior.newValue;draw();}if(area==='local'&&Number.isFinite(changes.courseTrackerMapWidth?.newValue)&&changes.courseTrackerMapWidth.newValue>0){mapWidth=changes.courseTrackerMapWidth.newValue;host.style.setProperty('--course-map-width',mapWidth+'px');}if(area==='local'&&changes.courseTrackerHoleCapacity){holeCapacities=changes.courseTrackerHoleCapacity.newValue||{};draw();}if(area==='local'&&changes.courseTrackerHistory?.newValue?.entries)historyStore={entries:changes.courseTrackerHistory.newValue.entries.filter(h=>h.timingVersion===timingVersion)};const shared=changes.courseTrackerFavorites?.newValue;if(area==='local'&&shared?.event===event&&JSON.stringify([...favorites])!==JSON.stringify(shared.favorites||[])){favorites=new Set(shared.favorites||[]);draw();}if(area==='local'&&changes.preferences){settings=changes.preferences.newValue||{};draw();}};
    host.oncontextmenu=e=>{e.preventDefault();root.querySelector('.context')?.remove();const menu=make('div','',root);menu.className='context';button('Course traffic settings…',menu,async()=>{menu.remove();if(api.runtime?.sendMessage)await api.runtime.sendMessage({type:'settings',section:'course-traffic'}).catch(()=>{});});button('Cancel',menu,()=>menu.remove());};
    api.storage.onChanged.addListener(changed);
    style.textContent+=`:host([data-embedded]){position:relative!important;inset:auto!important;display:block!important;width:100%!important;z-index:auto!important} :host([data-embedded]) article{width:100%!important;height:auto!important;max-width:none;max-height:none;min-width:0;box-shadow:none} :host([data-embedded]) main{max-height:none;overflow:auto;display:grid;grid-template-columns:repeat(auto-fit,var(--course-map-width,620px));justify-content:start;gap:12px;align-items:start;padding:8px}:host([data-embedded]) main>section{min-width:0;border:1px solid var(--al);border-radius:6px;padding:6px}:host([data-embedded]) main>:not(section){grid-column:1 / -1} :host([data-embedded]) header{cursor:default} :host([data-embedded]) [data-history-controls]{position:relative!important;inset:auto!important;margin:8px}`;
    let nativePageTitle,embeddedPageTitle;
    function updateEmbeddedTitle(){
      const name=clean(data?.event?.Name)||clean(document.querySelector('h1')?.textContent)||clean((nativePageTitle||'').split(' · ').slice(1).filter(part=>part!=='PDGA Tournament Manager').join(' · '))||'Event '+event;
      embeddedPageTitle='Course Traffic · '+name;document.title=embeddedPageTitle;
    }
    function setEmbedded(active){
      if(embedded===active)return;
      if(active){
        nativePageTitle=document.title;updateEmbeddedTitle();
        floatingOpened=opened;floatingSize=panelSize;hostPosition=host.getAttribute('style');embedded=true;opened=true;panelSize={};historyAt=null;historyPlaying=false;
        nativeMain=document.querySelector('div[role="main"]');if(nativeMain){nativeMainHidden=nativeMain.hidden;nativeMain.hidden=true;}
        previousTab=embeddedTab.parentElement.querySelector('li.current');previousTab?.classList.remove('current');embeddedTab.classList.add('current');embeddedTab.querySelector('a').setAttribute('aria-current','page');
        embeddedMount.hidden=false;embeddedMount.append(host);host.removeAttribute('style');host.setAttribute('data-embedded','');
      }else{
        if(document.title===embeddedPageTitle)document.title=nativePageTitle;
        embedded=false;for(const state of coursePlayback.values())state.playing=false;opened=!!floatingOpened;panelSize=floatingSize||{};nativeMain&&(nativeMain.hidden=nativeMainHidden);previousTab?.classList.add('current');embeddedTab?.classList.remove('current');embeddedTab?.querySelector('a').removeAttribute('aria-current');
        document.documentElement.append(host);host.removeAttribute('data-embedded');if(hostPosition)host.setAttribute('style',hostPosition);else host.removeAttribute('style');embeddedMount.hidden=true;
      }
    }
    function leaveEmbedded(){setEmbedded(false);const address=new URL(window.location.toString());if(address.hash==='#pdga-course-traffic'){address.hash='';history.replaceState(null,'',address);}draw();}
    function embeddedNavigation(){if(!embeddedTab)return;setEmbedded(location.hash==='#pdga-course-traffic');draw();if(embedded&&(!data||Date.now()-savedAt>=60000))read();}
    if(!options.popup&&/^\/apps\/tournament\/manager\/[1-9]\d*(?:\/|$)/u.test(new URL(pageAddress()).pathname)){
      const nav=document.querySelector('nav.tm-global ul.nav.admin'),players=nav&&[...nav.querySelectorAll('li')].find(li=>li.querySelector('a')?.textContent.trim()==='Players');
      if(players){
        embeddedTab=document.createElement('li');embeddedTab.dataset.pdgaTrafficTab='';const link=document.createElement('a');link.href='#pdga-course-traffic';link.textContent='Course Traffic';embeddedTab.append(link);embeddedGap=document.createTextNode(' ');players.after(embeddedGap,embeddedTab);
        embeddedMount=document.createElement('div');embeddedMount.dataset.pdgaTrafficPage='';embeddedMount.hidden=true;nav.closest('nav').after(embeddedMount);
        link.onclick=event=>{event.preventDefault();if(location.hash!=='#pdga-course-traffic'){const address=new URL(window.location.toString());address.hash='pdga-course-traffic';history.pushState(null,'',address);}embeddedNavigation();};
        window.addEventListener('popstate',embeddedNavigation);window.addEventListener('hashchange',embeddedNavigation);
        if(location.hash==='#pdga-course-traffic')setEmbedded(true);
      }
    }
    (options.initialState?Promise.resolve(options.initialState):api.storage.local.get(['preferences','courseTrackerFavorites','courseTrackerView','courseTrackerPopupView','courseTrackerEmbeddedView','courseTrackerSnapshot','courseTrackerCooldown','courseTrackerScaleByPar','courseTrackerScaleByDistance','courseTrackerWrap','courseTrackerSplitByLayout','courseTrackerAccessibleColors','courseTrackerColorScheme','courseTrackerGroupSize','courseTrackerDotInterior','courseTrackerHighlightTopWaits','courseTrackerDarkMode','courseTrackerHoleTimeWarnings','courseTrackerGroupTimeWarnings','courseTrackerHoleWaitWarnings','courseTrackerShowHoleTimes','courseTrackerHoleCapacity','courseTrackerCropDelays','courseTrackerMapWidth','courseTrackerHistory'])).then(result=>{if(stopped)return;mapWidth=Number.isFinite(result.courseTrackerMapWidth)&&result.courseTrackerMapWidth>0?result.courseTrackerMapWidth:620;historyStore={entries:(result.courseTrackerHistory?.entries||[]).filter(h=>h.timingVersion===timingVersion)};cropLongPauses=result.courseTrackerCropDelays!==false;holeCapacities=result.courseTrackerHoleCapacity||{};settings=result.preferences||{};colorScheme=['pdga','stoplight','accessible'].includes(result.courseTrackerColorScheme)?result.courseTrackerColorScheme:result.courseTrackerAccessibleColors===true?'accessible':'stoplight';accessibleColors=colorScheme==='accessible';dotMode=['none','size','remaining','division'].includes(result.courseTrackerDotInterior)?result.courseTrackerDotInterior:result.courseTrackerGroupSize===true?'size':'none';highlightTopWaits=result.courseTrackerHighlightTopWaits===true;darkMode=result.courseTrackerDarkMode===true;host.toggleAttribute('data-dark',darkMode);groupTimeWarnings=result.courseTrackerGroupTimeWarnings===undefined?result.courseTrackerHoleTimeWarnings!==false:result.courseTrackerGroupTimeWarnings!==false;holeWaitWarnings=result.courseTrackerHoleWaitWarnings===undefined?result.courseTrackerHoleTimeWarnings!==false:result.courseTrackerHoleWaitWarnings!==false;showHoleTimes=result.courseTrackerShowHoleTimes===true;wrapLinear=result.courseTrackerWrap!==false;splitByLayout=result.courseTrackerSplitByLayout===true;scaleByDistance=result.courseTrackerScaleByDistance===true;scaleByPar=!scaleByDistance&&result.courseTrackerScaleByPar!==false;cooldownUntil=Number(result.courseTrackerCooldown)||0;nextReadAt=Math.max(nextReadAt,cooldownUntil);event=context(pageAddress());const v=(embedded?result.courseTrackerEmbeddedView:options.popup?result.courseTrackerPopupView:null)||result.courseTrackerView;if(v?.event===event&&(!opened||options.popup||embedded)){opened=options.popup||embedded||!!v.opened;round=options.round||v.round||'';historyAt=!embedded&&Number.isFinite(v.historyAt)?v.historyAt:null;historyExpanded=!embedded&&!!v.historyExpanded;historySpeed=Number.isInteger(v.historySpeed)&&v.historySpeed>=1&&v.historySpeed<=15?v.historySpeed:3;hidden=new Set(v.hidden||[]);pinned=new Map(v.pinned||[]);favorites=new Set(v.favorites||[]);panelSize=options.popup||embedded?{}:{width:v.width,height:v.height};if(!options.popup&&!embedded&&v.left&&v.top){host.style.left=v.left;host.style.top=v.top;host.style.right='auto';host.style.bottom='auto';}}
      if(result.courseTrackerFavorites?.event===event)favorites=new Set(result.courseTrackerFavorites.favorites||[]);
      if(!busy){const cached=unpack(result.courseTrackerSnapshot,event,round);if(cached){data=cached;if(data.event.CurrentProgressOnly)lightweightEvent=event;savedAt=result.courseTrackerSnapshot.timingVersion===timingVersion?result.courseTrackerSnapshot.savedAt||0:0;rosterEvidence=result.courseTrackerSnapshot.rosterEvidence||[];statusInfo=result.courseTrackerSnapshot.statusInfo||null;assignmentCache=result.courseTrackerSnapshot.assignmentCache||[];}}
      if(data?.model?.courses.length&&savedAt>0&&!historyStore.entries.some(h=>h.event===event&&h.round===round)){historyStore=trimHistory({entries:[...historyStore.entries,captureHistory(null,data,event,round,savedAt)]});api.storage.local.set({courseTrackerHistory:historyStore}).catch(()=>{});}
      refresh();if(opened&&data&&(Date.now()-savedAt>=60000||options.popup&&!data.event.Name))read();
    });
    function clamp(){if(!host.style.left)return;const r=host.getBoundingClientRect();host.style.left=Math.max(0,Math.min(innerWidth-r.width,r.left))+'px';host.style.top=Math.max(0,Math.min(innerHeight-45,r.top))+'px';}
    window.addEventListener('resize',clamp);
    const infoWindows=new Map();
    const infoSource=id=>[...root.querySelectorAll('.tip.pinned')].find(tip=>tip.dataset.course===id);
    function renderDetachedGroup(entry){
      const source=displayData()?.model?.courses.find(course=>course.key===entry.courseKey)||data?.model?.courses.find(course=>course.key===entry.courseKey)||layoutTracks(data?.model?.courses||[],true).find(course=>course.key===entry.courseKey);if(!source)return false;
      const replay=courseReplay(source),at=replay.state.at??Date.now();if(!replay.view.model.courses.length)return false;const course=estimatedPositions(configuredCourse(replay.view.model.courses[0]),at,replay.view.event);
      const players=entry.state.players||[],group=course.groups.find(g=>g.key===entry.state.key)||course.groups.find(g=>players.length&&players.every(p=>g.players.some(other=>String(other.resultId||other.name)===String(p.resultId||p.name))));if(!group)return false;
      ensureGroupPlaces(group).catch(()=>{});
      const target=entry.content;target.className='tip pinned';const add=(tag,text,parent=target)=>{const node=entry.window.document.createElement(tag);if(text!==undefined)node.textContent=text;parent.append(node);return node;};
      const label=group.hole||course.holes.at(-1)?.label||'',summary=groupSummary(group,label);add('div',group.finished?'Finished · '+[...new Set(group.players.map(p=>p.division))].join(', '):group.pendingSubmission?'Finished · not submitted':group.waiting?'Not started · '+(group.tee||'Time unassigned'):summary.heading).className='tip-heading';if(summary.layout)add('div',summary.layout).className='tip-layout';
      const metrics=add('div');metrics.className='tip-metrics';const metric=(label,value)=>{const row=add('div',undefined,metrics);row.className='tip-metric';add('span',label+':',row);return add('strong',value,row);};
      metric(group.shotgun?'Starting hole':'Tee time',group.shotgun?group.start:group.tee||'Not assigned');metric('Elapsed time',groupElapsed(group,replay.view.event,round,at));metric('Wait caused',waitingTotalText(analysisForCourse(source,at,replay.view.event).waitingTotals.get(group.key)));metric('Last score update',lastScoreUpdate(group,at));
      if(!group.finished&&!group.waiting&&!group.pendingSubmission){const peers=course.groups.filter(g=>!g.finished&&!g.waiting&&!g.pendingSubmission&&g.hole===group.hole),position=queuePositions(peers,0,1,1,course.shotgun,holeCapacity(course,group.hole)).find(slot=>slot.group.key===group.key),playing=!!position&&position.t>0&&!position.onDeck&&!position.preTee,timing=timeOnHole(group,course,replay.view.event,at,playing),value=metric(playing?'Time on this hole':'Time waiting on tee',timing.text),warning=groupTimeWarnings&&!timing.paused&&holeWarning(timing.minutes,false,colorScheme);if(warning)value.style.cssText='background:'+warning.detailColor+';color:'+(warning.ink||(warning.intensity<.5?'#17314f':'white'))+';padding:1px 5px;border-radius:4px';}
      if(group.estimatedPosition||scoringStale(group,at,{...replay.view.event,delays:course.delays})){const stale=add('div','Scoring data is stale.');stale.dataset.staleWarning='';stale.style.cssText='color:#facc15;background:#facc151a;border:1px solid #facc1566;border-radius:4px;padding:4px 6px;margin:5px 0';}
      const roster=add('div');roster.className='tip-players';const mixed=new Set(group.players.map(p=>p.division)).size>1,link=(p,label,parent)=>{const a=add('a',label,parent);a.href=scorecardUrl(event,p.division,round);a.target='_blank';a.rel='noopener noreferrer';return a;};
      for(const player of group.players){const row=add('div',undefined,roster);row.className='tip-player';row.dataset.csvRecord=JSON.stringify({Name:player.name,Division:player.division,Place:player.place??'',Tied:!!player.tied,'Score relative to par':Number.isFinite(player.scoreToPar)?player.scoreToPar:''});const place=add('small',player.place>0?(player.tied?'T':'')+player.place+' ·':'— ·',row);place.dataset.playerPlace='';place.title='Current division placing; historical placing is not reconstructed.';place.style.cssText='flex:none;color:#c6d8eb;font-weight:600';const name=add('span',undefined,row);if(mixed&&scorecardUrl(event,player.division,round)){link(player,player.name,name);name.append(entry.window.document.createTextNode(' ('+player.division+')'));}else name.textContent=player.name;if(replay.state.at==null)keeperIndicator(row,!eventComplete(data.event)&&globalThis.PDGADnfReview?PDGADnfReview.statusFor(player,group,round):player.keeperStatus);const score=player.scoreToPar;add('strong',player.recordedDnf?'DNF':Number.isFinite(score)?score===0?'E':score>0?'+'+score:String(score):'—',row).className='tip-score';}

      if(!mixed&&group.players[0]&&scorecardUrl(event,group.players[0].division,round))link(group.players[0],'View division scores',target);
      const id=JSON.stringify([course.key,group.players.map(p=>String(p.resultId||p.name)).sort()]),favorite=add('button',favorites.has(id)?'★ Favorited':'☆ Favorite group');favorite.type='button';favorite.setAttribute('aria-label','Favorite group');favorite.setAttribute('aria-pressed',String(favorites.has(id)));favorite.style.cssText='margin:8px 0 0 8px;background:#253e5e;color:#ffe19a;border:1px solid #7890ab';favorite.onclick=()=>{if(favorites.has(id))favorites.delete(id);else favorites.add(id);persist();draw();};groupFooter(target);return true;
    }
    function addCsvExport(panel,content=()=>panel){
      if(panel.querySelector('[data-info-csv]'))return;
      const control=button('Export CSV',panel,()=>{const csv=infoCsv(content(),[['Event',event],['Round',round]]),doc=panel.ownerDocument,url=URL.createObjectURL(new Blob(['\uFEFF',csv],{type:'text/csv;charset=utf-8'})),link=doc.createElement('a');link.href=url;link.download='course-traffic-'+event+'-round-'+round+'-details.csv';doc.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);});
      control.dataset.infoCsv='';control.style.cssText='display:block;margin-top:8px;font:inherit;padding:3px 7px;background:var(--ab,#edf3fa);color:var(--ai,#17314f);border:1px solid #8c9eb5';
    }
    function fitInfoPanel(tip){
      if(!tip.isConnected||!tip.textContent||tip.hasAttribute('popover')&&!tip.matches(':popover-open'))return;
      const viewport=window.visualViewport,left=viewport?.offsetLeft||0,top=viewport?.offsetTop||0,width=viewport?.width||innerWidth,height=viewport?.height||innerHeight,gutter=8;
      tip.style.maxHeight=Math.max(40,height-gutter*2)+'px';tip.style.maxWidth=Math.max(40,width-gutter*2)+'px';tip.style.overflow='auto';
      const box=tip.getBoundingClientRect(),anchor=pinned.get(tip.dataset.course)?.anchor,desiredX=anchor?anchor.x-box.width-12:box.left,desiredY=anchor?anchor.y-box.height-12:box.top;
      tip.style.left=Math.max(left+gutter,Math.min(left+width-box.width-gutter,desiredX))+'px';tip.style.top=Math.max(top+gutter,Math.min(top+height-box.height-gutter,desiredY))+'px';
    }
    function fitOpenInfoPanels(){for(const tip of root.querySelectorAll('.tip'))fitInfoPanel(tip);}
    function syncInfoWindows(){
      // Native top-layer panels escape embedded page stacking contexts and the toolbar.
      for(const tip of root.querySelectorAll('.tip')){
        if(typeof tip.showPopover!=='function')continue;
        if(!tip.textContent){if(tip.matches(':popover-open'))tip.hidePopover();continue;}
        if(!tip.hasAttribute('popover')){tip.setAttribute('popover','manual');tip.style.margin='0';tip.style.right='auto';tip.style.bottom='auto';}
        if(!tip.matches(':popover-open'))try{tip.showPopover();}catch{};infoPanelResize.observe(tip);
      }
      for(const tip of root.querySelectorAll('.tip.pinned')){
        addCsvExport(tip);
        if(tip.querySelector('[data-info-popout]'))continue;
        const action=button('↗',tip,()=>{
          const sourceId=tip.dataset.course,state=structuredClone(pinned.get(sourceId)||{}),id=JSON.stringify([event,round,sourceId,state.key||state.analysis||state.status,state.hole||'']),existing=infoWindows.get(id);
          if(existing&&!existing.window.closed){existing.window.focus();return;}
          const separate=window.open('about:blank','_blank','popup,width=760,height=560');
          if(!separate){action.title='Allow pop-ups for this site to open this info window.';return;}
          const doc=separate.document;installFonts(doc);doc.title='Course Traffic details';
          const css=doc.createElement('style');css.textContent=style.textContent+'body{margin:0;background:#1c304b;color:white;font:13px "Source Sans 3",sans-serif}body>.tip{position:relative!important;inset:auto!important;display:block!important;width:100%!important;max-width:none!important;max-height:none!important;min-width:0!important;box-shadow:none;border:0;pointer-events:auto!important} [data-info-popout],[aria-label="Dismiss group details"]{display:none!important}';doc.head.append(css);
          const content=doc.createElement('div');content.className=tip.className;doc.body.append(content);
          const courseKey=displayData()?.model?.courses.find(course=>sourceId===course.key||sourceId.startsWith('analysis:'+course.key+':')||sourceId.startsWith('status:'+course.key+':'))?.key;infoWindows.set(id,{window:separate,content,signature:'',sourceId,state,courseKey,event,round});
          syncInfoWindows();
        });const dismiss=tip.querySelector('[aria-label="Dismiss group details"]');action.dataset.infoPopout='';action.setAttribute('aria-label','Pop out info panel');action.title='Open this info panel in a separate live-updating window';action.style.cssText='position:absolute;right:36px;top:5px;width:24px;height:24px;padding:0;background:white;color:#17314f;font:18px "Source Sans 3",sans-serif';action.style.top=dismiss?.style.top||'5px';action.style.cssText+=';display:inline-flex;align-items:center;justify-content:center;line-height:1;box-sizing:border-box';action.textContent='';const icon=document.createElementNS('http://www.w3.org/2000/svg','svg');icon.setAttribute('viewBox','0 0 24 24');icon.setAttribute('aria-hidden','true');icon.style.cssText='display:block;width:14px;height:14px;flex:none';const path=document.createElementNS(icon.namespaceURI,'path');for(const [key,value]of Object.entries({d:'M6 18 18 6M7 6h11v11',fill:'none',stroke:'currentColor','stroke-width':'2.4','stroke-linecap':'round','stroke-linejoin':'round'}))path.setAttribute(key,value);icon.append(path);action.append(icon);
      }
      fitOpenInfoPanels();
      for(const [id,entry]of infoWindows){
        if(entry.window.closed){infoWindows.delete(id);continue;}
        const theme=getComputedStyle(host);for(const name of ['--ab','--ai','--am','--al','--as'])entry.window.document.body.style.setProperty(name,theme.getPropertyValue(name));
        const actual=entry.content,temporary=entry.window.document.createElement('div');entry.content=temporary;let available=false;
        try{if(entry.event===event&&entry.round===round){if(entry.state.key)available=renderDetachedGroup(entry);else{const renderer=infoRenderers.get(entry.courseKey)?.[entry.state.analysis?'analysis':'status'];if(renderer){renderer(entry);available=true;}}}}catch(error){temporary.textContent='Unable to update these details: '+error.message;available=true;}finally{entry.content=actual;}
        if(!available){temporary.className='tip';temporary.textContent='This selection is not available at the current round or history time. Return to live view or select its round to update it.';}
        addCsvExport(temporary,()=>entry.content);const html=temporary.innerHTML;if(entry.signature!==html||entry.renderedData!==data){entry.renderedData=data;const top=entry.window.scrollY,searchBefore=actual.querySelector('[data-timing-search]'),searchSelection=searchBefore&&entry.window.document.activeElement===searchBefore?[searchBefore.selectionStart,searchBefore.selectionEnd]:null;actual.className=temporary.className;actual.replaceChildren(...temporary.childNodes);if(searchSelection){const search=actual.querySelector('[data-timing-search]');search?.focus({preventScroll:true});search?.setSelectionRange(...searchSelection);}entry.signature=html;entry.window.scrollTo(0,top);}
      }
    }
    const infoPanelResize=new ResizeObserver(entries=>{for(const entry of entries)fitInfoPanel(entry.target);});window.addEventListener('resize',fitOpenInfoPanels);window.visualViewport?.addEventListener('resize',fitOpenInfoPanels);
    const infoObserver=new MutationObserver(syncInfoWindows);infoObserver.observe(root,{childList:true,subtree:true});
    const infoTimer=setInterval(syncInfoWindows,1000);
    const dismissOutside=e=>{const path=e.composedPath();for(const tip of root.querySelectorAll('.tip.pinned'))if(!path.includes(tip))tip.querySelector('[aria-label="Dismiss group details"]')?.click();};
    document.addEventListener('pointerdown',dismissOutside,true);
    const clearHover=event=>{const active=event?.composedPath?.().find(node=>node.dataset?.courseTip)?.dataset.courseTip;for(const tip of root.querySelectorAll('.tip:not(.pinned)'))if(tip.dataset.course!==active&&(tip.childNodes.length||tip.finishMarker||tip.hoverIndicator)){tip.replaceChildren();delete tip.dataset.shownGroup;tip.finishMarker?.remove();tip.finishMarker=null;tip.hoverIndicator?.remove();tip.hoverIndicator=null;}};
    document.addEventListener('pointermove',clearHover,true);window.addEventListener('blur',clearHover);
    const clockTimer=setInterval(()=>{if(document.hidden&&!infoWindows.size)return;try{if(!historyPlaying&&data?.model){let changed=false;for(const course of displayData().model.courses){const state=coursePlayback.get(course.key);if(!state?.playing||hidden.has(course.key))continue;const r=courseReplay(course);state.at=r.axis.toTime(r.axis.toOffset(state.at??r.bounds.start)+state.speed*60000);if(state.at>=r.bounds.end){state.at=r.bounds.complete?r.bounds.end:null;state.playing=false;}changed=true;}if(changed)schedulePlaybackDraw();else for(const update of clockUpdates)update();return;}if(historyPlaying&&data?.model){const bounds=masterBounds(),axis=playbackAxis(bounds);historyAt=axis.toTime(axis.toOffset(historyAt??bounds.start)+historySpeed*60000);if(historyAt>=bounds.end){historyAt=bounds.complete?bounds.end:null;historyPlaying=false;}applyMasterTime();draw();}else if(historyAt===null)for(const update of clockUpdates)update();}catch(error){playbackFailure(error);}},1000);
    timer=setInterval(()=>{if(event!==context(pageAddress()))refresh();else if(opened&&(!document.hidden||infoWindows.size)&&(settings.showCourseTrackerControls!==false||embedded)&&Date.now()>=nextReadAt)read();},5000);
    return {refresh,open(){event=context(pageAddress());opened=true;persist();draw();if(!data||Date.now()-savedAt>=60000)read();},stop(){stopped=true;historyDragCleanup?.();infoObserver.disconnect();infoPanelResize.disconnect();window.removeEventListener('resize',fitOpenInfoPanels);window.visualViewport?.removeEventListener('resize',fitOpenInfoPanels);clearInterval(infoTimer);for(const entry of infoWindows.values())if(!entry.window.closed)entry.window.close();infoWindows.clear();sizeObserver?.disconnect();abort?.abort();clearInterval(timer);clearInterval(clockTimer);clockUpdates=[];window.removeEventListener('resize',clamp);document.removeEventListener('pointerdown',dismissOutside,true);document.removeEventListener('pointermove',clearHover,true);window.removeEventListener('blur',clearHover);api.storage.onChanged.removeListener(changed);if(embedded)setEmbedded(false);coursePlayback.clear();courseReplayCache.clear();courseAnalysisCache.clear();if(playbackDrawTimer!==null){clearTimeout(playbackDrawTimer);playbackDrawTimer=null;}for(const box of courseHistoryNodes.values())box.remove();courseHistoryNodes.clear();window.removeEventListener('popstate',embeddedNavigation);window.removeEventListener('hashchange',embeddedNavigation);embeddedTab?.remove();embeddedGap?.remove();embeddedMount?.remove();host.remove();}};
  }
  globalThis.PDGACourseTracker={applyRecordedDnfs,remainingGroups,stackDivisionPill,activeRound,divisionInterior,dotInterior,fillKeeperUnknowns,keeperIndicator,liveKeeperStatus,playTimeMetrics,isShotgunStart,layoutTracks,infoCsv,context,eventComplete,resolveTimeZone,bulk,visibleDivisions,currentProgress,pendingCardTiming,bulkEnteredTimes,smallGroup,matchingCardTimes,holeCapacity,observeThrowPlay,detectDelays,activeDuration,pauseAt,historyCuts,historyAxis,combinedWaiting,courseAnalysis,averageGroupWait,runningPlaces,topWaitHoles,qualifiesWaitHighlight,scoringStale,estimatedPositions,scorecardGroups,model,holeDetails,relativeScore,throwProgress,groupThrowProgress,timeOnHole,holeWarning,groupSummary,scorecardUrl,lastScoreUpdate,averagePlayTime,statusGroups,scaledHoles,trackMotion,captureHistory,trimHistory,reconstructHistory,historyView,historyBounds,point,dotPoint,queuePositions,elapsed,groupElapsed,color,start};
})();
