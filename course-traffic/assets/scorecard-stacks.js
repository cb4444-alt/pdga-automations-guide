/* Presentation only: preserve original scorecards, headers, forms and handlers. */
(() => {
  const key='scorecardStackingEnabled';
  const summaryKey='scorecardSummaryFields';
  const text=node=>String(node?.textContent||'').replace(/\s+/g,' ').trim();
  const deleted=table=>table.matches('.deleted,.is-deleted,.tm-scorecard-deleted,[data-deleted="true"]')||/\bdeleted\b/i.test(text(table.querySelector('.tm-scorecard-meta')));
  function hasStats(cell){
    const value=text(cell);
    if(/^(?:[·.\-–—]|none|no|n\/a|0)$/i.test(value))return false;
    if(value)return true;
    return !!cell.querySelector('a[href],button,[role="button"],svg,img,i:not([class*="times"]):not([class*="minus"]):not([class*="xmark"])');
  }
  const context=address=>{try{const url=new URL(address);return url.origin==='https://www.pdga.com'&&/^\/apps\/tournament\/manager\/[1-9]\d*\/round_scorecards\/?$/.test(url.pathname);}catch{return false;}};
  function describe(table){
    const rows=[...table.tBodies].flatMap(body=>[...body.rows]);
    const players=rows.map(row=>row.querySelector('td.tm-scorecard-player')).filter(Boolean);
    if(!players.length||players.length!==rows.length)return null;
    const names=players.map(text);
    if(names.some(name=>!name)||new Set(names).size!==names.length)return null;
    const labels=[...table.tHead?.rows||[]].filter(row=>!row.querySelector('.tm-scorecard-meta'));
    const statsColumns=new Set(labels.flatMap(row=>[...row.cells].flatMap((cell,index)=>/^stats$/i.test(text(cell))?[index]:[])));
    const scoreCells=row=>[...row.cells].filter((cell,index)=>!statsColumns.has(index));
    const values=rows.map(row=>({name:text(row.querySelector('.tm-scorecard-player')),cells:scoreCells(row).map(text),cellNodes:scoreCells(row),row})).sort((a,b)=>a.name.localeCompare(b.name));
    const stats=rows.flatMap(row=>[...statsColumns].flatMap(index=>row.cells[index]?[{name:text(row.querySelector('.tm-scorecard-player')),cell:row.cells[index]}]:[]));
    return {table,stats,statsHeaders:labels.flatMap(row=>[...row.cells].filter((cell,index)=>statsColumns.has(index))),roster:JSON.stringify([...names].sort()),signature:JSON.stringify({labels:labels.map(row=>scoreCells(row).map(text)),rows:values.map(({name,cells})=>({name,cells})),foot:[...table.tFoot?.rows||[]].map(row=>scoreCells(row).map(text))}),values,author:text(table.querySelector('.tm-scorecard-meta-content span'))||'Unknown scorekeeper'};
  }
  function stackSummary(cards,doc,address){
    const result={players:cards[0]?.values.length||0,playtime:'Unavailable',course:'Not listed',layout:'Not listed'};
    try{
      const url=new URL(address),event=url.pathname.match(/\/manager\/(\d+)\//)?.[1],round=url.searchParams.get('round');
      if(event&&round&&globalThis.PDGAPlayTimes){
        const page=doc.implementation.createHTMLDocument(doc.title),nav=page.createElement('nav');nav.className='nav division';nav.textContent=url.searchParams.get('division')||'';page.body.append(nav);
        for(const card of cards){const copy=card.table.cloneNode(true),id=card.table.dataset.pdgaScorecardId;if(id&&!copy.querySelector('[name=delete_scorecard_id]')){const identity=page.createElement('input');identity.type='hidden';identity.name='delete_scorecard_id';identity.value=id;copy.append(identity);}page.body.append(copy);}
        const parsed=PDGAPlayTimes.parse(page.documentElement.outerHTML,address,event,round,doc.documentElement.dataset.pdgaTimingZone),rows=PDGAPlayTimes.groups(parsed.cards);
        if(rows.length===1){result.players=rows[0].playerCount;result.playtime=rows[0].playtime||'Unavailable';}
      }
    }catch{/* Missing timestamps/identifiers must not invent a duration. */}
    for(const kind of ['course','layout']){
      const selector=`[data-${kind}-name],.tm-scorecard-${kind},.${kind}-name`;
      const read=root=>[...(root.matches?.(selector)?[root]:[]),...root.querySelectorAll(selector)].filter(node=>!node.closest('nav')).map(node=>node.getAttribute(`data-${kind}-name`)||text(node)).filter(Boolean);
      const local=cards.flatMap(card=>read(card.table.closest('.tm-scorecard-list-item')||card.table));
      const names=[...new Set(local.length?local:read(doc))];
      if(names.length===1)result[kind]=names[0];else if(names.length>1)result[kind]='Multiple / unclear';
    }
    return result;
  }
  function mergeMissingTotals(cards){
    const buckets=new Map(),blank=value=>/^(?:|[-—–·])$/.test(value);
    for(const card of cards){
      const data=JSON.parse(card.signature),totals=new Set(data.labels.flatMap(row=>row.flatMap((label,index)=>/^(?:total|tot\.?)(?:\s*)$/i.test(label)?[index]:[])));
      if(!totals.size)continue;
      const holes=JSON.parse(card.signature);for(const row of holes.rows)for(const index of totals)row.cells[index]='<total>';
      const key=JSON.stringify(holes);if(!buckets.has(key))buckets.set(key,[]);buckets.get(key).push({card,data,totals});
    }
    for(const bucket of buckets.values()){
      if(bucket.length<2)continue;
      for(const {card,data,totals}of bucket){let missing=false;
        for(const [rowIndex,row]of data.rows.entries())for(const index of totals)if(blank(row.cells[index])){
          const values=[...new Set(bucket.map(item=>item.data.rows[rowIndex]?.cells[index]).filter(value=>value!==undefined&&!blank(value)))];
          if(values.length===1){row.cells[index]=values[0];missing=true;}
        }
        card.signature=JSON.stringify(data);card.missingTotal=missing;
      }
    }
    return cards;
  }
  async function loadAssignments(address,request=fetch,signal){
    if(!context(address))throw new Error('Open the event Scorecards page first.');
    const source=new URL(address),event=source.pathname.match(/\/manager\/(\d+)\//)[1],round=source.searchParams.get('round');
    const root=`${source.origin}/apps/tournament/manager/${event}/layouts`;
    const read=async url=>{const response=await request(url,{credentials:'same-origin',cache:'no-store',signal});if(!response.ok||new URL(response.url).origin!==source.origin||new URL(response.url).pathname!==new URL(root).pathname)throw new Error('Could not read Layout Assignments. Check Tournament Manager sign-in.');return response.text();};
    const [assignments,courses]=await Promise.all([read(root),read(root+'?section=courses')]);
    const chosen=PDGAPlayTimes.rounds(assignments,event).find(item=>String(item.id)===round);
    if(!chosen)throw new Error('Current round not found in Layout Assignments.');
    return PDGAPlayTimes.layouts(assignments,courses,event,round,chosen.token);
  }
  function pageSummary(tables,doc,address,assignments,playerDivisions){
    const active=tables.filter(table=>!deleted(table)),players=new Set(),rosters=new Map();
    for(const table of active){for(const cell of table.querySelectorAll('tbody .tm-scorecard-player'))if(text(cell))players.add(playerKey(text(cell)));const card=describe(table);if(!card)continue;if(!rosters.has(card.roster))rosters.set(card.roster,[]);rosters.get(card.roster).push(card);}
    const timed=[],layouts=new Map();let unresolvedLayouts=0;
    const pooled=!!assignments&&((assignments.poolAssignments||[]).some(row=>row.pool)||[...assignments.divisions.values()].some(ids=>ids.size>1));
    const summarize=rows=>{const durations=rows.map(row=>row.minutes),min=Math.min(...durations),max=Math.max(...durations);return {timed:rows.length,average:rows.length?Math.round(durations.reduce((sum,value)=>sum+value,0)/rows.length):null,fastest:rows.filter(row=>row.minutes===min),slowest:rows.filter(row=>row.minutes===max)};};
    for(const cards of rosters.values()){
      const summary=stackSummary(cards,doc,address),match=summary.playtime.match(/^(\d+):(\d{2})$/),row=match?{minutes:Number(match[1])*60+Number(match[2]),players:cards[0].values.map(value=>value.name),count:summary.players}:null;if(row)timed.push(row);
      if(!pooled)continue;
      const members=cards[0].values.map(value=>{const division=playerDivisions?.get(playerKey(value.name));return division?playerAssignment(assignments,division,value.name,playerDivisions?.layouts):null;});
      if(members.some(member=>!member?.confirmed)){unresolvedLayouts++;continue;}
      for(const id of new Set(members.flatMap(member=>[...member.ids]))){const choice=assignments.choices.find(choice=>choice.id===id);if(!choice)continue;if(!layouts.has(id))layouts.set(id,{id,course:choice.course,layout:choice.layout,groups:0,rows:[]});const bucket=layouts.get(id);bucket.groups++;if(row)bucket.rows.push(row);}
    }
    return {players:players.size,groups:rosters.size,...summarize(timed),pooled,unresolvedLayouts,layouts:[...layouts.values()].map(({rows,...layout})=>({...layout,...summarize(rows)})).sort((a,b)=>a.course.localeCompare(b.course)||a.layout.localeCompare(b.layout))};
  }
  function assignedNames(assignments,division){
    const ids=assignments.divisions.get(division),entries=assignments.choices.filter(choice=>ids?.has(choice.id));
    if(!entries.length)return {course:'Unassigned',layout:'Unassigned'};
    const courses=[...new Set(entries.map(entry=>entry.course))];
    return {course:courses.length===1?courses[0]:'Unconfirmed: '+courses.join(' or '),layout:entries.length===1?entries[0].layout:'Unconfirmed: '+entries.map(entry=>entry.layout).join(' or ')};
  }
  const playerKey=name=>String(name).normalize('NFKC').replace(/\s+/g,' ').trim().toLocaleLowerCase();
  function layoutColor(name){
    const colors={red:'#b91c1c',blue:'#1d4ed8',green:'#15803d',white:'#646464',black:'#000000',yellow:'#827000',gold:'#876500',orange:'#b45309',purple:'#7e22ce',pink:'#be185d',silver:'#646464',gray:'#646464',grey:'#646464',brown:'#92400e',teal:'#0f766e'};
    const matches=[...new Set(String(name||'').toLowerCase().split(/[^a-z]+/).map(word=>Object.hasOwn(colors,word)?word:word.endsWith('s')?word.slice(0,-1):word).filter(word=>Object.hasOwn(colors,word)).map(word=>colors[word]))];
    return matches.length===1?matches[0]:null;
  }
  function playerAssignment(assignments,division,name,livePlayers=new Map()){
    const allowed=assignments.divisions.get(division)||new Set(),recorded=livePlayers.get(division+':'+playerKey(name));
    const ids=recorded?.size===1&&[...recorded].every(id=>allowed.has(id))?recorded:allowed;
    const entries=assignments.choices.filter(choice=>ids.has(choice.id));
    if(entries.length!==1)return {...assignedNames(assignments,division),ids,confirmed:false,pool:''};
    const entry=entries[0],pools=[...new Set((assignments.poolAssignments||[]).filter(item=>item.division===division&&item.layoutId===entry.id).map(item=>item.pool).filter(Boolean))];
    return {course:entry.course,layout:entry.layout,ids,confirmed:true,pool:pools.length===1?pools[0]:''};
  }
  async function loadPlayers(address,assignments,request=fetch,signal){
    const source=new URL(address),event=source.pathname.match(/\/manager\/(\d+)\//)[1],found=new Map(),layouts=new Map();
    const codes=[...assignments.divisions.keys()];
    for(let offset=0;offset<codes.length;offset+=4)await Promise.all(codes.slice(offset,offset+4).map(async division=>{
      const url=`${source.origin}/api/v1/feat/live-tournaments/${event}/event-division-results/${encodeURIComponent(division)}`;
      const response=await request(url,{credentials:'same-origin',cache:'no-store',signal});
      if(!response.ok||new URL(response.url).origin!==source.origin)throw Error('Player divisions unavailable.');
      const data=await response.json();if(!Array.isArray(data.results))throw Error('Player divisions unavailable.');
      if(String(data.tournament?.tournId)===event)for(const [name,ids]of PDGAPlayTimes.livePlayerLayouts(data,event,division,source.searchParams.get('round')))layouts.set(name,ids);
      for(const item of data.results){const player=item.liveResult;if(player?.division!==division||String(player.tournId)!==event)continue;
        const name=playerKey([player.firstName,player.lastName].join(' '));if(!name)continue;
        if(!found.has(name))found.set(name,new Set());found.get(name).add(division);
      }
    }));
    const players=new Map([...found].filter(([,codes])=>codes.size===1).map(([name,codes])=>[name,[...codes][0]]));players.layouts=layouts;return players;
  }
  const allContext=address=>{try{const url=new URL(address);return url.origin==='https://www.pdga.com'&&/^\/apps\/tournament\/manager\/[1-9]\d*\/(round_scorecards|round_score_edit|hole_scores)\/?$/.test(url.pathname);}catch{return false;}};
  const searchContext=address=>allContext(address)||/^https:\/\/www\.pdga\.com\/apps\/tournament\/manager\/[1-9]\d*\/score_notes(?:[/?#]|$)/.test(address);
  function nativeSearch(doc,address){
    const nav=doc.querySelector('ul.nav.division');if(!nav)return {stop(){}};
    const tools=doc.createElement('div'),input=doc.createElement('input'),clear=doc.createElement('button'),count=doc.createElement('span'),style=doc.createElement('style');
    tools.dataset.pdgaNativeScoreSearch='';tools.style.cssText='display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin:12px 0';input.type='search';input.placeholder='Player or division search';input.setAttribute('aria-label','Player or division search');input.style.cssText='width:240px;max-width:100%;padding:6px 9px;border:1px solid #839ca8;border-radius:5px';clear.type='button';clear.textContent='×';clear.setAttribute('aria-label','Clear player or division search');count.setAttribute('role','status');count.style.fontSize='12px';tools.append(input,clear,count);nav.after(tools);style.textContent='[data-pdga-native-search-hidden]{display:none!important}';tools.append(style);
    const normalize=value=>String(value||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();let timer;
    const reset=()=>{for(const node of doc.querySelectorAll('[data-pdga-native-search-hidden]'))node.removeAttribute('data-pdga-native-search-hidden');};
    const apply=()=>{
      reset();const all=doc.querySelector('[data-pdga-all-scorecard-view]:not([hidden])');tools.hidden=!!all;tools.style.display=all?'none':'flex';if(all)return;
      const summary=[...doc.querySelectorAll('.pdga-scorecard-page-summary')].find(node=>!node.closest('[data-pdga-all-scorecard-view]'));
      if(summary&&summary.nextSibling!==tools)summary.after(tools);
      const terms=normalize(input.value).split(/\s+/).filter(Boolean),division=normalize(new URL(address).searchParams.get('division')||text(nav.querySelector('li.current')));let found=0;const matchingCards=new Set();
      const tables=[...doc.querySelectorAll('table')].filter(table=>!table.closest('[data-pdga-all-scorecard-view]')&&(nav.compareDocumentPosition(table)&4));
      for(const table of tables){
        const card=table.matches('table.tm-scorecard');let matches=0;
        for(const row of table.querySelectorAll('tbody tr')){if(!row.querySelector('td'))continue;const names=[...row.querySelectorAll('.tm-scorecard-player,a[href*="/player/"],a[href*="hole_scores_player"]')].map(text).join(' ')||text(row);const match=terms.every(term=>normalize(names+' '+division).includes(term));if(match){matches++;found++;}else if(terms.length&&!card)row.dataset.pdgaNativeSearchHidden='';}
        if(card){const container=table.closest('.pdga-scorecard-stack,.tm-scorecard-list-item')||table;if(matches)matchingCards.add(container);if(terms.length&&!matches)container.dataset.pdgaNativeSearchHidden='';}
      }
      for(const container of matchingCards)container.removeAttribute('data-pdga-native-search-hidden');
      clear.hidden=!terms.length;const label=terms.length?`${found} matching player${found===1?'':'s'}`:'';if(count.textContent!==label)count.textContent=label;
    };
    input.oninput=apply;clear.onclick=()=>{input.value='';apply();input.focus();};input.onkeydown=e=>{if(e.key==='Escape'){e.preventDefault();input.value='';apply();}};
    const observer=new MutationObserver(()=>{clearTimeout(timer);timer=setTimeout(apply,80);});observer.observe(doc.body,{childList:true,subtree:true});doc.addEventListener('pdga-scorecards-rendered',apply);doc.defaultView.addEventListener('hashchange',apply);apply();
    return {stop(){observer.disconnect();clearTimeout(timer);doc.removeEventListener('pdga-scorecards-rendered',apply);doc.defaultView.removeEventListener('hashchange',apply);reset();tools.remove();}};
  }
  function allDivisions(doc,address,fetcher=fetch){
    if(!allContext(address))return {stop(){}};
    const nav=doc.querySelector('ul.nav.division');if(!nav)return {stop(){}};
    const base=new URL(address),isCards=/round_scorecards\/?$/.test(base.pathname),isRound=/round_score_edit\/?$/.test(base.pathname),kind=isCards?'scorecards':'scores',round=base.searchParams.get('round')||'1',items=[...nav.children],links=new Map(),selection=new Map();
    const scoreTables=page=>{const divisionNav=page.querySelector('ul.nav.division');return [...(divisionNav?.parentElement.querySelectorAll(isRound?'table.round-scores':'table')||[])].filter(table=>!!(divisionNav.compareDocumentPosition(table)&4)).slice(0,isRound?undefined:1);};
    const native=isCards?[...doc.querySelectorAll('.tm-scorecard-list-item,.tm-bulk-actions')]:scoreTables(doc).map(table=>isRound?table.closest('form')||table:table);
    for(const item of items){const link=item.querySelector('a'),division=text(item);if(!/^[A-Z]+\d*$/.test(division))continue;const url=link?new URL(link.getAttribute('href'),address):new URL(address);if(!link)url.searchParams.set('division',division);if(!url.searchParams.has('round'))url.searchParams.set('round',round);if(url.origin===base.origin&&url.pathname===base.pathname&&url.searchParams.get('round')===round)links.set(division,url.href);}
    if(!links.size)return {stop(){}};
    const allRoundKey='pdga-all-round-navigation:'+base.pathname.split('/')[4];
    try{const previous=JSON.parse(doc.defaultView.sessionStorage.getItem(allRoundKey)||'null');if(previous?.active&&previous.round!==round&&previous.path===base.pathname&&!doc.defaultView.location.hash&&/round_scorecards|round_score_edit/.test(base.pathname))doc.defaultView.history.replaceState(null,'','#pdga-all-scorecards');}catch{}
    const rememberAllRound=active=>{try{doc.defaultView.sessionStorage.setItem(allRoundKey,JSON.stringify({active,round,path:base.pathname}));}catch{}};
    const leaveAllForDivision=e=>{if(e.target.closest?.('ul.nav.division a:not([data-pdga-all-scorecards])'))rememberAllRound(false);};doc.addEventListener('click',leaveAllForDivision,true);
    const allNavigationLinks=new Map();
    const syncAllNavigation=enabled=>{
      for(const [link,href]of allNavigationLinks)link.setAttribute('href',href);
      allNavigationLinks.clear();
      if(!enabled)return;
      for(const link of doc.querySelectorAll('a[href]')){
        let destination;try{destination=new URL(link.getAttribute('href'),address);}catch{continue;}
        if(!allContext(destination.href)||(destination.pathname===base.pathname&&destination.searchParams.get('round')===round)||destination.pathname.split('/')[4]!==base.pathname.split('/')[4]||link.closest('ul.nav.division,[data-pdga-all-scorecard-view]'))continue;
        allNavigationLinks.set(link,link.getAttribute('href'));destination.hash='pdga-all-scorecards';link.href=destination.href;
      }
    };
    const li=doc.createElement('li'),tab=doc.createElement('a');tab.textContent='All';tab.href='#pdga-all-scorecards';tab.dataset.pdgaAllScorecards='';li.append(tab);nav.prepend(li);
    const host=doc.createElement('section'),notice=doc.createElement('p'),cards=doc.createElement('div');host.dataset.pdgaAllScorecardView='';host.hidden=true;notice.setAttribute('role','status');host.append(notice,cards);nav.after(host);
    const divisionStyle=doc.createElement('style');divisionStyle.textContent='[data-pdga-all-scorecard-view] .pdga-all-division{margin:10px 0 12px;border-top:3px solid #7598bd}[data-pdga-all-scorecard-view] [data-pdga-division-heading]{position:sticky;top:var(--pdga-division-sticky-top,0px);z-index:20;display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;margin:0 0 10px;padding:6px 12px;border-left:6px solid #176ca6;border-bottom:1px solid #9cb3ca;background:#e6eef7!important;color:#173849!important;box-shadow:0 3px 8px #0002}[data-pdga-division-heading] .pdga-division-code{font-size:18px;font-weight:800;letter-spacing:.04em;color:inherit!important;background:transparent!important;box-shadow:none!important}[data-pdga-division-heading] a{font-size:12px;font-weight:600;color:#145b8d!important}html[data-pdga-site-dark] [data-pdga-division-heading]{background:#243b55!important;color:#f1f7ff!important;border-left-color:#8ac6ff;border-bottom-color:#607d9d}html[data-pdga-site-dark] [data-pdga-division-heading] a{color:#c0e1ff!important}html[data-pdga-site-dark] .pdga-all-division{border-top-color:#607d9d}';host.prepend(divisionStyle);
    const stickyOffset=()=>{let edge=0;for(const toolbar of doc.querySelectorAll('[data-pdga-toolbar]')){const box=toolbar.getBoundingClientRect(),css=doc.defaultView.getComputedStyle(toolbar);if(css.position==='fixed'&&box.height>0&&box.top<=1&&box.bottom>0)edge=Math.max(edge,box.bottom);}const top=Math.ceil(edge)+'px';if(host.style.getPropertyValue('--pdga-division-sticky-top')!==top)host.style.setProperty('--pdga-division-sticky-top',top);};stickyOffset();
    const toolbarObserver=new MutationObserver(stickyOffset);toolbarObserver.observe(doc.body,{attributes:true,attributeFilter:['style']});doc.defaultView.addEventListener('resize',stickyOffset);
    divisionStyle.textContent+='[data-pdga-all-scorecard-view] [data-pdga-division-collapsed="true"]>.pdga-all-division-body{display:none!important}[data-pdga-division-heading] .pdga-division-toggle{display:inline-flex;align-items:center;gap:10px;padding:3px 0!important;border:0!important;background:transparent!important;color:inherit!important;cursor:pointer;font:inherit;box-shadow:none!important}[data-pdga-division-heading] .pdga-division-toggle svg,[data-pdga-division-heading] .pdga-division-toggle svg *{background:transparent!important;box-shadow:none!important}[data-pdga-division-heading] .pdga-division-toggle:focus-visible{outline:2px solid currentColor;outline-offset:4px}';
    divisionStyle.textContent+='html[data-pdga-site-dark] [data-pdga-all-scorecard-view] [data-pdga-division-heading] :is(.pdga-division-toggle,.pdga-division-code){background:transparent!important;box-shadow:none!important}';
    divisionStyle.textContent+='[data-pdga-all-scorecard-view] [data-pdga-division-empty="true"]{display:none!important}';
    const collapsedDivisions=new Map();
    const divisionUpdaters=new Map(),bulkToggle=doc.createElement('button');bulkToggle.type='button';bulkToggle.dataset.pdgaToggleAllDivisions='';bulkToggle.style.cssText='margin:4px 0 2px;padding:6px 12px;border:1px solid #839ca8;border-radius:5px;cursor:pointer';host.insertBefore(bulkToggle,cards);
    const tools=doc.createElement('div'),search=doc.createElement('input'),clearSearch=doc.createElement('button'),searchCount=doc.createElement('span');tools.dataset.pdgaAllSearchTools='';tools.style.cssText='display:flex;align-items:center;flex-wrap:wrap;gap:8px;margin:8px 0';bulkToggle.before(tools);tools.append(bulkToggle,search,clearSearch,searchCount);search.type='search';search.placeholder='Player or division search';search.setAttribute('aria-label','Player or division search');search.style.cssText='width:240px;max-width:100%;padding:6px 9px;border:1px solid #839ca8;border-radius:5px';clearSearch.type='button';clearSearch.textContent='×';clearSearch.setAttribute('aria-label','Clear player or division search');clearSearch.hidden=true;searchCount.setAttribute('role','status');searchCount.setAttribute('aria-live','polite');searchCount.style.cssText='font-size:12px';
    divisionStyle.textContent+='[data-pdga-all-scorecard-view] [data-pdga-search-hidden="true"]{display:none!important}[data-pdga-all-scorecard-view] [data-pdga-search-match="true"]{text-decoration:underline;text-decoration-thickness:2px;text-underline-offset:3px}';
    let searchQuery='',savedCollapse=null,loadingDivisions=false;const expandedForSearch=new Set(),normalizeSearch=value=>String(value||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase().replace(/\s+/g,' ').trim();
    const syncCollapseAll=()=>{const sections=[...cards.querySelectorAll('.pdga-all-division')].filter(section=>section.dataset.pdgaDivisionEmpty!=='true'&&section.dataset.pdgaSearchHidden!=='true'&&section.dataset.pdgaConflictsHidden!=='true'),collapsed=sections.length>0&&sections.every(section=>section.dataset.pdgaDivisionCollapsed==='true'),label=collapsed?'Expand all':'Collapse all';if(bulkToggle.textContent!==label)bulkToggle.textContent=label;bulkToggle.setAttribute('aria-label',label+' divisions');bulkToggle.disabled=!sections.length;};syncCollapseAll();
    function applySearch(){
      let layoutChanged=false;const query=normalizeSearch(search.value),changed=query!==searchQuery;if(changed){if(query&&!searchQuery)savedCollapse=new Map(collapsedDivisions);expandedForSearch.clear();searchQuery=query;}
      clearSearch.hidden=!query;const matches=new Set();
      for(const node of cards.querySelectorAll('[data-pdga-search-hidden],[data-pdga-search-match]')){node.removeAttribute('data-pdga-search-hidden');node.removeAttribute('data-pdga-search-match');}
      if(!query&&savedCollapse){layoutChanged=[...links.keys()].some(division=>(collapsedDivisions.get(division)===true)!==(savedCollapse.get(division)===true));collapsedDivisions.clear();for(const [division,value]of savedCollapse)collapsedDivisions.set(division,value);savedCollapse=null;for(const show of divisionUpdaters.values())show();}
      for(const section of cards.querySelectorAll('.pdga-all-division')){
        const parts=query.split(' ').filter(Boolean),matching=name=>parts.every(part=>normalizeSearch(name).includes(part));let found=false;
        if(parts.length&&section.dataset.pdgaConflictsHidden!=='true'){
          if(isCards){
            for(const card of section.querySelectorAll('.tm-scorecard-list-item,.pdga-scorecard-stack')){let hit=false;if(card.dataset.pdgaConflictsHidden!=='true')for(const player of card.querySelectorAll('.tm-scorecard-player'))if(player.closest('table.tm-scorecard').dataset.pdgaConflictsHidden!=='true'&&!deleted(player.closest('table.tm-scorecard'))&&matching(text(player)+' '+(player.dataset.pdgaSearchDivision||player.dataset.pdgaPlayerDivision||section.dataset.division))){hit=true;matches.add(normalizeSearch(text(player)));player.dataset.pdgaSearchMatch='true';}card.dataset.pdgaSearchHidden=String(!hit);found=found||hit;}
          }else for(const row of section.querySelectorAll('tbody tr')){const player=row.querySelector('td.name')||row.querySelector('td'),hit=!!player&&matching(text(player)+' '+section.dataset.division);row.dataset.pdgaSearchHidden=String(!hit);if(hit){found=true;matches.add(normalizeSearch(text(player)));player.dataset.pdgaSearchMatch='true';}}
          // A local no-match result leaves its header and search accessible.
          section.dataset.pdgaSearchHidden=String(!!query&&!found);if(found&&!expandedForSearch.has(section.dataset.division)){if(collapsedDivisions.get(section.dataset.division)===true)layoutChanged=true;collapsedDivisions.set(section.dataset.division,false);expandedForSearch.add(section.dataset.division);divisionUpdaters.get(section.dataset.division)?.();}
        }else if(query&&section.dataset.pdgaConflictsHidden==='true')section.dataset.pdgaSearchHidden='true';
      }
      const label=query?`${matches.size} player${matches.size===1?'':'s'} found`+(loadingDivisions?' · More divisions are loading…':''):'';if(searchCount.textContent!==label)searchCount.textContent=label;syncCollapseAll();return layoutChanged;
    }
    search.oninput=()=>{if(applySearch())doc.dispatchEvent(new Event('pdga-scorecard-layout'));};clearSearch.onclick=()=>{search.value='';search.oninput();search.focus();};search.onkeydown=event=>{if(event.key==='Escape'&&search.value){event.preventDefault();clearSearch.click();}};
    const onScorecardsRendered=()=>{if(active&&applySearch())doc.dispatchEvent(new Event('pdga-scorecard-layout'));};doc.addEventListener('pdga-scorecards-rendered',onScorecardsRendered);
    bulkToggle.onclick=()=>{const collapse=bulkToggle.textContent==='Collapse all';for(const division of links.keys())collapsedDivisions.set(division,collapse);for(const show of divisionUpdaters.values())show();syncCollapseAll();doc.dispatchEvent(new Event('pdga-scorecard-layout'));};
    const collapseObserver=new MutationObserver(syncCollapseAll);collapseObserver.observe(cards,{childList:true,subtree:true,attributes:true,attributeFilter:['data-pdga-division-empty','data-pdga-division-collapsed']});
    function retainDeleteForms(copy,id,url){
      if(!isCards||!id)return;
      for(const form of copy.querySelectorAll('form')){
        const identities=form.querySelectorAll('[name=delete_scorecard_id]'),buttons=form.querySelectorAll('button.tm-scorecard-delete,input.tm-scorecard-delete');
        if(form.getAttribute('method')?.toLowerCase()!=='post'||identities.length!==1||identities[0].value!==id||identities[0].type!=='hidden'||buttons.length!==1||form.querySelector('[name=restore_scorecard_id]'))continue;
        const target=new URL(form.getAttribute('action')||url,url),source=new URL(url);
        if(target.origin!==source.origin||target.pathname!==source.pathname||['round','division'].some(key=>target.searchParams.has(key)&&target.searchParams.get(key)!==source.searchParams.get(key)))continue;
        // Keep the exact original card ID and hidden fields (including CSRF tokens).
        // Only this single-card form is live; bulk actions are never imported.
        for(const node of [form,...form.querySelectorAll('*')])for(const attribute of [...node.attributes])if(/^on/i.test(attribute.name))node.removeAttribute(attribute.name);
        form.dataset.pdgaAllDelete=id;source.hash='pdga-all-scorecards';form.action=source.href;form.removeAttribute('target');
        form.onsubmit=event=>{if(!active||stopped||identities[0].value!==id||!doc.defaultView.confirm('Delete this scorecard?'))event.preventDefault();};
      }
    }
    const reader=globalThis.PDGAPlayTimes?.createReader?.({fetchPage:fetcher,minimumInterval:1000});let active=false,stopped=false,controller,loaded=false,originalTitle,hiddenStates=new Map();const seen=new Set();
    function restore(){active=false;syncAllNavigation(false);controller?.abort();host.hidden=true;li.classList.remove('current');tab.removeAttribute('aria-current');if(originalTitle!==undefined){doc.title=originalTitle;originalTitle=undefined;}for(const [node,state]of hiddenStates){node.hidden=state;}hiddenStates.clear();for(const [item,state]of selection){item.replaceChildren(...state.nodes);item.className=state.className;}selection.clear();}
    async function open(){
      if(stopped||active)return;active=true;rememberAllRound(true);syncAllNavigation(true);originalTitle=doc.title;doc.title=(isCards?'Scorecards':isRound?'Round '+round+' Scores':'Hole Scores')+' · All divisions · '+originalTitle;
      for(const item of items){selection.set(item,{nodes:[...item.childNodes],className:item.className});const division=text(item);item.classList.remove('current');const link=doc.createElement('a');link.href=links.get(division)||address;link.textContent=division;item.replaceChildren(link);}
      for(const node of native){hiddenStates.set(node,node.hidden);node.hidden=true;}host.hidden=false;li.classList.add('current');tab.setAttribute('aria-current','page');
      if(loaded){applySearch();return;}controller=new AbortController();const signal=controller.signal;cards.replaceChildren();divisionUpdaters.clear();syncCollapseAll();seen.clear();loadingDivisions=true;applySearch();let count=0;const failures=[];
      for(const [division,url]of links){
        if(signal.aborted||stopped)break;notice.textContent=`Loading ${kind}: ${count}/${links.size} divisions checked (${division})…`;
        try{
          const response=reader?await reader(url,signal,message=>{notice.textContent=message;}):await fetcher(url,{credentials:'same-origin',signal}).then(async r=>{if(!r.ok)throw Error('HTTP '+r.status);return {html:await r.text(),url:r.url};});
          const target=new URL(response.url||url);if(target.origin!==base.origin||target.pathname!==base.pathname||target.searchParams.get('round')!==round||target.searchParams.get('division')!==division)throw Error('The scorecard page redirected; check your Tournament Manager sign-in.');
          const page=new DOMParser().parseFromString(response.html,'text/html');if(!page.querySelector('ul.nav.division'))throw Error('Scorecard page could not be verified.');
          const section=doc.createElement('section'),heading=doc.createElement('h3'),code=doc.createElement('span'),source=doc.createElement('a'),toggle=doc.createElement('button'),body=doc.createElement('div');section.className='pdga-all-division';section.dataset.division=division;heading.dataset.pdgaDivisionHeading=division;code.className='pdga-division-code';code.textContent=division;source.textContent='Open '+division+' division';source.href=url;
          toggle.type='button';toggle.className='pdga-division-toggle';toggle.dataset.pdgaDivisionToggle=division;body.className='pdga-all-division-body';body.id='pdga-all-'+base.pathname.split('/').at(-1)+'-'+round+'-'+division;toggle.setAttribute('aria-controls',body.id);
          const caret=doc.createElementNS('http://www.w3.org/2000/svg','svg');caret.setAttribute('viewBox','0 0 16 16');caret.setAttribute('width','16');caret.setAttribute('height','16');caret.setAttribute('aria-hidden','true');caret.style.cssText='flex:none';const line=doc.createElementNS(caret.namespaceURI,'path');line.setAttribute('d','M3 5l5 5 5-5');line.setAttribute('fill','none');line.setAttribute('stroke','currentColor');line.setAttribute('stroke-width','2');line.setAttribute('stroke-linecap','round');line.setAttribute('stroke-linejoin','round');caret.append(line);toggle.append(caret,code);heading.append(toggle,source);section.append(heading,body);
          const showDivision=()=>{const collapsed=collapsedDivisions.get(division)===true;section.dataset.pdgaDivisionCollapsed=String(collapsed);toggle.setAttribute('aria-expanded',String(!collapsed));toggle.setAttribute('aria-label',(collapsed?'Expand ':'Collapse ')+code.textContent+' division');caret.style.transform=collapsed?'rotate(-90deg)':'none';};divisionUpdaters.set(division,showDivision);showDivision();toggle.onclick=()=>{collapsedDivisions.set(division,collapsedDivisions.get(division)!==true);showDivision();syncCollapseAll();doc.dispatchEvent(new Event('pdga-scorecard-layout'));};
          for(const card of isCards?page.querySelectorAll('.tm-scorecard-list-item'):scoreTables(page)){const id=isCards?(card.querySelector('[name=delete_scorecard_id]')?.value||card.querySelector('[name=restore_scorecard_id]')?.value):null;if(id&&seen.has(id))continue;if(id)seen.add(id);const copy=doc.importNode(card,true);if(isCards){const table=copy.querySelector('table.tm-scorecard');if(table&&id)table.dataset.pdgaScorecardId=id;if(table&&card.querySelector('[name=restore_scorecard_id]'))table.dataset.deleted='true';}retainDeleteForms(copy,id,url);for(const input of copy.querySelectorAll('input,select,textarea'))if(!input.closest('form[data-pdga-all-delete]'))input.replaceWith(doc.createTextNode(input.value||'—'));for(const node of copy.querySelectorAll('script,form,button,.tm-scorecard-delete,.tm-scorecard-restore'))if(node.tagName==='SCRIPT'||!node.closest('form[data-pdga-all-delete]'))node.remove();for(const node of copy.querySelectorAll('[id]'))node.removeAttribute('id');for(const link of copy.querySelectorAll('a[href]')){const href=new URL(link.getAttribute('href'),url);if(href.origin!==base.origin||!/^https:$/.test(href.protocol))link.remove();else link.href=href.href;}body.append(copy);}
          if(!section.querySelector('table')){const empty=doc.createElement('p');empty.textContent=`No additional ${kind} for this division.`;body.append(empty);}if(signal.aborted||stopped)break;cards.append(section);applySearch();
        }catch(error){if(signal.aborted||stopped)break;failures.push(division+': '+error.message);if(/429|sign-in|redirect/.test(error.message))break;}finally{count++;}
      }
      if(!signal.aborted&&!stopped){loadingDivisions=false;loaded=failures.length===0;notice.textContent=`Checked ${count}/${links.size} divisions. Combined view; open a division to edit original ${kind}.`+(failures.length?' '+failures.join(' '):'');if(failures.length){const retry=doc.createElement('button');retry.type='button';retry.textContent='Retry loading divisions';retry.onclick=()=>{restore();open();};notice.append(' ',retry);}applySearch();}
    }
    tab.onclick=e=>{e.preventDefault();doc.defaultView.history.replaceState(null,'','#pdga-all-scorecards');open();};
    const navigation=()=>{if(doc.defaultView.location.hash==='#pdga-all-scorecards')open();else {rememberAllRound(false);restore();}};doc.defaultView.addEventListener('hashchange',navigation);if(doc.defaultView.location.hash==='#pdga-all-scorecards')open();
    return {open,stop(){stopped=true;doc.removeEventListener('click',leaveAllForDivision,true);restore();toolbarObserver.disconnect();collapseObserver.disconnect();doc.removeEventListener('pdga-scorecards-rendered',onScorecardsRendered);doc.defaultView.removeEventListener('resize',stickyOffset);doc.defaultView.removeEventListener('hashchange',navigation);li.remove();host.remove();}};
  }
  function start(chrome,doc=document,address=doc.location.href,options={}){
    const native=searchContext(address)?nativeSearch(doc,address):{stop(){}};
    const allView=allDivisions(doc,address,options.fetcher||fetch),all={open:allView.open,stop(){native.stop();allView.stop();}};
    if(searchContext(address)&&!context(address))return all;
    delete doc.documentElement.dataset.pdgaTimingZone;
    let enabled=true,stopped=false,scheduled,controlsVisible=true,conflictsOnly=false;
    let summaryFields={course:true,layout:true,colors:true};
    let assignments,playerDivisions,layoutError='';
    const layoutAbort=new AbortController();
    const originals=new Map(),hidden=[],marked=[],added=[],groups=[],movedStats=[];
    const expandedCards=new WeakMap(),tableStyles=new Map(),movedDeletes=[],movedKeepers=[],divisionLabels=[],mixedKeepers=[];
    const panel=doc.createElement('div'),button=doc.createElement('button'),status=doc.createElement('span'),style=doc.createElement('style');
    panel.dataset.pdgaScorecardToggle='';panel.style.cssText='display:flex;align-items:center;gap:12px;flex-wrap:wrap;margin:14px 0';
    button.type='button';button.style.cssText='padding:8px 12px;border:1px solid #839ca8;border-radius:6px;background:#eef3fa;color:#173849;cursor:pointer';
    status.setAttribute('role','status');panel.append(button,status);
    const conflictLabel=doc.createElement('label'),conflictToggle=doc.createElement('input');conflictToggle.type='checkbox';conflictToggle.setAttribute('aria-label','Only conflicting scorecards');conflictLabel.style.cssText='display:inline-flex;align-items:center;gap:5px;margin:0;cursor:pointer';conflictLabel.append(conflictToggle,doc.createTextNode('Only conflicting scorecards'));panel.insertBefore(conflictLabel,status);conflictToggle.onchange=async()=>{conflictsOnly=conflictToggle.checked;render();try{await chrome.runtime.sendMessage({type:'scorecard-window-filter',enabled:conflictsOnly});}catch{status.textContent+=' Could not save filter preference.';}};
    const summaryInputs={};
    const colorStyle=doc.createElement('style');doc.head.append(colorStyle);
    const applySummaryVisibility=()=>{for(const kind of ['course','layout','colors']){summaryInputs[kind].checked=summaryFields[kind];if(kind==='colors'){colorStyle.disabled=!summaryFields.colors;continue;}for(const item of doc.querySelectorAll(`[data-pdga-scorecard-summary="${kind}"]`))item.hidden=!summaryFields[kind];}};
    for(const kind of ['course','layout','colors']){
      const caption=kind==='colors'?'Color by division':`Show ${kind}`;
      const label=doc.createElement('label'),input=doc.createElement('input');input.type='checkbox';input.checked=true;input.setAttribute('aria-label',caption);label.style.cssText='display:inline-flex;align-items:center;gap:5px;margin:0;cursor:pointer';label.append(input,doc.createTextNode(caption));panel.insertBefore(label,status);summaryInputs[kind]=input;
      input.onchange=async()=>{summaryFields[kind]=input.checked;applySummaryVisibility();try{await chrome.storage.local.set({[summaryKey]:{...summaryFields}});}catch{status.textContent+=' Could not save summary visibility.';}};
    }
    style.textContent='[data-pdga-scorecard-hidden]{display:none!important}.pdga-scorecard-stack{margin:16px 0;padding:8px;border:1px solid #9aafc1;border-radius:6px}.pdga-scorecard-stack table{margin-top:0!important;margin-bottom:0!important}.pdga-scorecard-conflict{border:2px solid #c27800;background:#fff9e8}.pdga-scorecard-difference{background:#ffe09a!important;color:#442700!important;outline:2px solid #bd6500;outline-offset:-2px}.pdga-scorecard-summary{font-weight:600;margin:0 0 8px}.pdga-scorecard-author{font-weight:600;margin:12px 0 4px;color:#6e3c00}';
    doc.head.append(style);
    style.textContent+='[data-pdga-conflicts-hidden="true"]{display:none!important}';
    const baseDivision=new URL(address).searchParams.get('division')||text(doc.querySelector('.nav.division strong'));
    style.textContent+='.pdga-scorecard-mixed-divisions{color:#b42318}';
    style.textContent+='.pdga-scorecard-mixed-keeper[data-pdga-player-division]::after{content:" (" attr(data-pdga-keeper-label) ")"}';
    const updateColors=()=>{colorStyle.textContent=PDGACore.divisionCodes.map((code,index)=>{const entries=assignments?.choices.filter(choice=>assignments.divisions.get(code)?.has(choice.id))||[];const colors=entries.map(entry=>layoutColor(entry.layout));const matched=colors.length&&colors.every(color=>color&&color===colors[0])?colors[0]:null;const color=code===baseDivision?'#000':matched||`hsl(${index*137.508%360} 75% 30%)`;const darkColor=code===baseDivision||color==='#000000'?'#fff':`color-mix(in srgb, ${color} 65%, white 35%)`;return `[data-pdga-player-division="${code}"],[data-pdga-player-division="${code}"] a{color:${color}!important}html[data-pdga-site-dark] [data-pdga-player-division="${code}"],html[data-pdga-site-dark] [data-pdga-player-division="${code}"] a{color:${darkColor}!important}`;}).join('');colorStyle.disabled=!summaryFields.colors;};
    function restore(){
      for(const node of doc.querySelectorAll('[data-pdga-conflicts-hidden]'))node.removeAttribute('data-pdga-conflicts-hidden');
      for(const {keeper,label}of mixedKeepers){keeper.classList.remove('pdga-scorecard-mixed-keeper');if(label===null)keeper.removeAttribute('data-pdga-keeper-label');else keeper.setAttribute('data-pdga-keeper-label',label);}mixedKeepers.length=0;
      for(const [node,value]of divisionLabels){if(value===null)node.removeAttribute('data-pdga-player-division');else node.setAttribute('data-pdga-player-division',value);}divisionLabels.length=0;
      for(const {keeper,wrapper}of movedKeepers){wrapper.before(keeper);wrapper.remove();}movedKeepers.length=0;
      for(const {button,wrapper}of movedDeletes){wrapper.before(button);wrapper.remove();}movedDeletes.length=0;
      for(const [table,values]of tableStyles)for(const [name,value,priority]of values){if(value)table.style.setProperty(name,value,priority);else table.style.removeProperty(name);}tableStyles.clear();
      for(const {cell,content}of movedStats)while(content.firstChild)cell.append(content.firstChild);movedStats.length=0;
      for(const element of hidden)element.removeAttribute('data-pdga-scorecard-hidden');hidden.length=0;
      for(const element of marked)element.classList.remove('pdga-scorecard-difference');marked.length=0;
      for(const element of added)element.remove();added.length=0;
      for(const [table,anchor]of originals){if(table.isConnected&&anchor.parentNode)anchor.after(table);anchor.remove();}originals.clear();
      for(const group of groups)group.remove();groups.length=0;
    }
    const hide=element=>{element.setAttribute('data-pdga-scorecard-hidden','');hidden.push(element);};
    function render(){
      if(stopped)return;observer.disconnect();restore();for(const node of doc.querySelectorAll('[data-pdga-native-search-hidden]'))node.removeAttribute('data-pdga-native-search-hidden');
      updateColors();
      const allView=doc.querySelector('[data-pdga-all-scorecard-view]:not([hidden])'),sectionOrders=new Map();
      // Restore places stacked cards back in their original wrappers. Search may
      // have hidden those empty wrappers; measure before reapplying the filter.
      if(allView)for(const node of allView.querySelectorAll('[data-pdga-search-hidden]'))node.removeAttribute('data-pdga-search-hidden');
      if(allView)for(const section of allView.querySelectorAll('.pdga-all-division'))section.dataset.pdgaDivisionEmpty='false';
      const tables=[...doc.querySelectorAll('table.tm-scorecard')].filter(table=>!table.closest('[hidden]'));
      const conflictRosters=new Map(),conflictTables=new Set();for(const table of tables){if(deleted(table))continue;const card=describe(table);if(!card)continue;if(!conflictRosters.has(card.roster))conflictRosters.set(card.roster,[]);conflictRosters.get(card.roster).push(card);}let conflictGroups=0;for(const cards of conflictRosters.values())if(new Set(mergeMissingTotals(cards).map(card=>card.signature)).size>1){conflictGroups++;for(const card of cards)conflictTables.add(card.table);}
      if(allView)for(const section of allView.querySelectorAll('.pdga-all-division')){
        const primary=section.dataset.division,codes=new Set([primary]);
        for(const player of section.querySelectorAll('.tm-scorecard-player')){const division=playerDivisions?.get(playerKey(text(player)));if(division){codes.add(division);player.dataset.pdgaSearchDivision=division;}else delete player.dataset.pdgaSearchDivision;}
        const ordered=[...codes].filter(Boolean).sort((a,b)=>Number(b===primary)-Number(a===primary)||a.localeCompare(b));sectionOrders.set(section,ordered);
        const label=ordered.join(', '),name=section.querySelector('.pdga-division-code'),toggle=section.querySelector('[data-pdga-division-toggle]');
        if(name&&name.textContent!==label)name.textContent=label;if(toggle)toggle.setAttribute('aria-label',(toggle.getAttribute('aria-expanded')==='false'?'Expand ':'Collapse ')+label+' division'+(codes.size>1?'s':''));
        for(const [index,code]of ordered.entries()){
          const palette=['#000','#1763a6','#943d83','#267043','#985100','#6544a0'],darkPalette=['#fff','#91caff','#e8a9d9','#9dd9b2','#ffcc8d','#c6b1ff'],color=palette[index]||`hsl(${index*137.508%360} 70% 30%)`,dark=darkPalette[index]||`hsl(${index*137.508%360} 75% 78%)`,selector=`.pdga-all-division[data-division="${primary}"] [data-pdga-player-division="${code}"]`;
          colorStyle.textContent+=`${selector},${selector} a{color:${color}!important}html[data-pdga-site-dark] ${selector},html[data-pdga-site-dark] ${selector} a{color:${dark}!important}`;
        }
      }
      button.textContent=`Stack matching scorecards: ${enabled?'On':'Off'}`;button.setAttribute('aria-pressed',String(enabled));
      panel.style.display=controlsVisible?'flex':'none';
      if(tables.length){if(allView){if(panel.parentElement!==allView)allView.prepend(panel);}else{const firstCard=tables[0].closest('.tm-scorecard-list-item')||tables[0];if(panel.parentElement!==firstCard.parentElement||panel.nextElementSibling!==firstCard)firstCard.before(panel);}}
      let matches=0,conflicts=0;
      if(enabled||allView){
        if(tables.length){
          const stats=pageSummary(tables,doc,address,assignments,playerDivisions),bar=doc.createElement('section');bar.className='pdga-scorecard-page-summary';bar.setAttribute('aria-label','Page play time summary');bar.style.cssText=`display:flex;flex-direction:column;gap:4px;padding:10px 12px;margin:8px 0 16px;width:${allView?'100%':tables[0].getBoundingClientRect().width+'px'};max-width:100%;min-width:0;box-sizing:border-box;overflow-wrap:anywhere;border:1px solid #9aafc1;border-radius:6px;background:#eef3fa;color:#173849;font:13px/1.5 PDGA-Source-Sans,sans-serif`;
          const duration=minutes=>minutes===null?'Unavailable':`${Math.floor(minutes/60)}:${String(minutes%60).padStart(2,'0')}`;
          const add=(label,value)=>{const item=doc.createElement('div'),heading=doc.createElement('strong');heading.textContent=label+': ';item.append(heading,doc.createTextNode(value));bar.append(item);};
          const groupDetails=row=>`${duration(row.minutes)} · ${row.count} player${row.count===1?'':'s'}: ${row.players.join(', ')}`;
          const addTiming=summary=>{
            if(summary.groups===1&&!allView)add('One group play time',summary.fastest.length?groupDetails(summary.fastest[0]):'Unavailable');
            else{add('Average play time',duration(summary.average));for(const [label,rows]of [['Fastest',summary.fastest],['Slowest',summary.slowest]])add(label,rows.length?rows.map(groupDetails).join(' | '):'Unavailable');}
            if(allView||summary.timed<summary.groups)add('Timing coverage',`${summary.timed} of ${summary.groups} groups have usable times`);
          };
          add('Total players',String(stats.players));addTiming(stats);
          for(const layout of stats.layouts){const heading=doc.createElement('strong');heading.dataset.pdgaLayoutTiming=layout.id;heading.textContent=`${layout.course} — ${layout.layout}`;heading.style.cssText='border-top:1px solid #b9c6d2;margin-top:4px;padding-top:6px';bar.append(heading);addTiming(layout);}
          if(stats.pooled&&stats.unresolvedLayouts)add('Layout coverage',`${stats.unresolvedLayouts} group${stats.unresolvedLayouts===1?'':'s'} excluded from layout summaries until every player's layout is confirmed`);
          bar.title='Times are hours:minutes, calculated once per group from current-page scorecards using Play Times rules. Deleted scorecards are excluded. Tied fastest/slowest groups are all listed.';
          panel.after(bar);added.push(bar);
        }
        const rosters=new Map();
        for(const table of enabled?tables:[]){if(deleted(table)){hide(table);continue;}const card=describe(table);if(!card)continue;if(!rosters.has(card.roster))rosters.set(card.roster,[]);rosters.get(card.roster).push(card);}
        for(const cards of rosters.values()){
          if(cards.length<2)continue;
          mergeMissingTotals(cards);const versions=new Map();
          for(const card of cards){if(!versions.has(card.signature))versions.set(card.signature,[]);versions.get(card.signature).push(card);}
          const conflict=versions.size>1;
          const orderedVersions=[...versions.values()].sort((a,b)=>b.length-a.length),ordered=orderedVersions.flat();
          const versionSections=new Map();
          const cardWidth=Math.max(...cards.map(({table})=>table.getBoundingClientRect().width));
          const group=doc.createElement('section'),summary=doc.createElement('p');group.className='pdga-scorecard-stack'+(conflict?' pdga-scorecard-conflict':'');summary.className='pdga-scorecard-summary';
          const info=stackSummary(cards,doc,address),line=doc.createElement('p');line.className='pdga-scorecard-group-info';line.style.cssText='margin:0;padding:6px 8px;font-weight:600;display:flex;flex-wrap:wrap;gap:6px 18px';
          const pageDivision=(allView?cards[0].table.closest('[data-division]')?.dataset.division:'')||new URL(address).searchParams.get('division')||text(doc.querySelector('.nav.division strong'));
          const members=cards[0].values.map(value=>{const division=playerDivisions?.get(playerKey(value.name))||'';return {name:value.name,division,assignment:assignments&&division?playerAssignment(assignments,division,value.name,playerDivisions?.layouts):null};});
          const divisions=[...new Set(members.map(member=>member.division).filter(Boolean))].sort((a,b)=>Number(b===pageDivision)-Number(a===pageDivision)||a.localeCompare(b));
          const mixed=divisions.length>1,colorDivision=!allView||mixed||(sectionOrders.get(cards[0].table.closest('.pdga-all-division'))?.length||0)>1;
          const layoutIds=new Set(members.flatMap(member=>[...member.assignment?.ids||[]]));
          const multipleLayouts=layoutIds.size>1;
          const colored=(label,code)=>{const span=doc.createElement('span');span.textContent=label;if(colorDivision)span.dataset.pdgaPlayerDivision=code;return span;};
          const divisionHeader=doc.createElement('span');divisionHeader.dataset.pdgaScorecardSummary='divisions';
          if(mixed){const warning=doc.createElement('span');warning.className='pdga-scorecard-mixed-divisions';warning.textContent='Mixed: ';const deleteButton=cards[0].table.querySelector('.tm-scorecard-delete');if(deleteButton)warning.style.color=doc.defaultView.getComputedStyle(deleteButton).color;divisionHeader.append(warning);}
          if(divisions.length){divisions.forEach((code,index)=>{if(index)divisionHeader.append(doc.createTextNode(', '));divisionHeader.append(colored(code,code));});if(members.some(member=>!member.division))divisionHeader.append(doc.createTextNode(' · Other divisions unverified'));}
          else divisionHeader.textContent=pageDivision||'Division unverified';line.append(divisionHeader);
          if(playerDivisions&&colorDivision)for(const card of cards){
            const nodes=[...card.table.querySelectorAll('.tm-scorecard-player'),card.table.querySelector('.tm-scorecard-meta-content span')].filter(Boolean);
            for(const node of nodes){const member=members.find(member=>playerKey(member.name)===playerKey(text(node)));if(!member?.division)continue;divisionLabels.push([node,node.getAttribute('data-pdga-player-division')]);node.setAttribute('data-pdga-player-division',member.division);if((mixed||multipleLayouts)&&!node.matches('.tm-scorecard-player')){mixedKeepers.push({keeper:node,label:node.getAttribute('data-pdga-keeper-label')});node.classList.add('pdga-scorecard-mixed-keeper');node.setAttribute('data-pdga-keeper-label',member.division+(multipleLayouts&&member.assignment?' — '+member.assignment.layout:''));}}
          }
          if(assignments){const names=divisions.length?members.filter(member=>member.assignment).map(member=>member.assignment):[assignedNames(assignments,pageDivision)];for(const kind of ['course','layout'])info[kind]=[...new Set(names.map(name=>name[kind]))].join('; ');}
          if(mixed||multipleLayouts||members.some(member=>member.assignment?.pool))info.layout=[...new Set(members.filter(member=>member.assignment).map(member=>`${member.division}${member.assignment.pool?` - Pool ${member.assignment.pool}`:''} — ${member.assignment.layout}`))].join('; ');
          else if(context(address)){for(const kind of ['course','layout'])if(info[kind]==='Not listed')info[kind]=layoutError?'Unavailable':'Loading…';}
          for(const [kind,label]of [['players',`Players: ${info.players}`],['playtime',`Play time: ${info.playtime}`],['course',`Course: ${info.course}`],['layout',`${multipleLayouts?'Layouts':'Layout'}: ${info.layout}`]]){
            const item=doc.createElement('span');item.textContent=label;item.dataset.pdgaScorecardSummary=kind;
            if(kind==='layout'&&(mixed||multipleLayouts||members.some(member=>member.assignment?.pool))){
              item.textContent=multipleLayouts?'Layouts: ':'Layout: ';
              const shared=new Map();
              for(const member of [...members].sort((a,b)=>divisions.indexOf(a.division)-divisions.indexOf(b.division))){
                if(!member.assignment)continue;
                const assignment=member.assignment,key=JSON.stringify([[...assignment.ids].sort(),assignment.course,assignment.layout]);
                if(!shared.has(key))shared.set(key,{assignment,divisions:new Map()});
                const label=member.division+(assignment.pool?` - Pool ${assignment.pool}`:'');shared.get(key).divisions.set(label,member.division);
              }
              for(const [index,entry]of [...shared.values()].entries()){
                if(index)item.append(doc.createTextNode('; '));
                const codes=[...entry.divisions],part=colored('',codes[0][1]);
                codes.forEach(([label,code],index)=>{if(index)part.append(doc.createTextNode(index===codes.length-1?(codes.length>2?', & ':' & '):', '));part.append(colored(label,code));});
                part.append(doc.createTextNode(' — '+entry.assignment.layout));item.append(part);
              }
            }
            if(kind==='course'||kind==='layout')item.hidden=!summaryFields[kind];line.append(item);
          }group.append(line);
          if(conflict){summary.textContent=`Scorecard discrepancies — ${versions.size} distinct versions from ${cards.length} scorecards`;group.append(summary);}
          for(const {table}of cards){const anchor=doc.createComment('Original scorecard position');table.before(anchor);originals.set(table,anchor);}
          originals.get(cards[0].table).after(group);groups.push(group);
          group.style.cssText=`width:${cardWidth+2}px;max-width:100%;box-sizing:border-box;overflow-x:auto;padding:0`;
          ordered.forEach(card=>{
            const matching=versions.get(card.signature),version=orderedVersions.indexOf(matching)+1;
            if(conflict&&card===matching[0]){
              const section=doc.createElement('section');section.className='pdga-scorecard-version';section.dataset.matchingScorecards=String(matching.length);section.style.cssText='margin:8px 0;border-top:1px solid #9aafc1;padding-top:4px';group.append(section);versionSections.set(card.signature,section);
              const author=doc.createElement('p');author.className='pdga-scorecard-author';author.textContent=`Version ${version} — ${matching.length} ${matching.length===1?'separate scorecard':'agreeing scorecards'} — Scorekeeper${matching.length===1?'':'s'}: ${matching.map(item=>item.author).join(', ')}`;section.append(author);added.push(author);
            }
            (versionSections.get(card.signature)||group).append(card.table);
            tableStyles.set(card.table,['width','min-width','max-width'].map(name=>[name,card.table.style.getPropertyValue(name),card.table.style.getPropertyPriority(name)]));
            const width=cardWidth+'px';
            card.table.style.setProperty('width',width,'important');card.table.style.setProperty('min-width',width,'important');card.table.style.setProperty('max-width','none','important');
            const keeper=card.table.querySelector('.tm-scorecard-meta-content span');
            const recordedStats=card.stats.filter(({cell})=>hasStats(cell));
            if(keeper&&recordedStats.length){
              const statsLine=doc.createElement('span');statsLine.className='pdga-scorecard-stats';statsLine.style.cssText='font-weight:normal;font-size:.9em;margin-left:12px;display:inline-flex;gap:10px;flex-wrap:wrap';statsLine.setAttribute('aria-label','Stats by player');
              const identity=doc.createElement('div');identity.className='pdga-scorecard-identity';identity.style.cssText='display:inline-flex;align-items:baseline;flex-wrap:wrap;gap:4px';
              keeper.before(identity);identity.append(keeper,statsLine);statsLine.style.marginLeft='0';statsLine.style.gap='4px';movedKeepers.push({keeper,wrapper:identity});added.push(statsLine);
              statsLine.append(doc.createTextNode('Stats: '));
              const self=name=>name.normalize('NFKC').toLocaleLowerCase()===card.author.normalize('NFKC').toLocaleLowerCase();
              for(const {name,cell}of [...recordedStats].sort((a,b)=>Number(self(b.name))-Number(self(a.name)))){
                const item=doc.createElement('span'),content=doc.createElement('span');if(!self(name))item.append(doc.createTextNode(name+' '));item.append(content);
                while(cell.firstChild)content.append(cell.firstChild);
                if(!text(content)&&!content.children.length)item.append(doc.createTextNode('—'));
                movedStats.push({cell,content});statsLine.append(item);hide(cell);
              }
            }
            if(keeper){for(const {cell}of card.stats)if(!hidden.includes(cell))hide(cell);for(const header of card.statsHeaders)hide(header);}
            const parts=[...[...card.table.tHead?.rows||[]].filter(row=>!row.querySelector('.tm-scorecard-meta')),...card.table.tBodies,...(card.table.tFoot?[card.table.tFoot]:[])];
            const header=card.table.querySelector('.tm-scorecard-meta-content')||card.table.querySelector('.tm-scorecard-meta');
            const expander=doc.createElement('button'),caret=doc.createElementNS('http://www.w3.org/2000/svg','svg');
            expander.type='button';expander.className='pdga-scorecard-expander';expander.style.cssText='display:flex;align-items:center;justify-content:center;width:36px;height:30px;flex:none;box-sizing:border-box;padding:5px;border:1px solid #839ca8;border-radius:3px;background:#fff;color:#173849;cursor:pointer';
            caret.setAttribute('viewBox','0 0 10 6');caret.setAttribute('width','16');caret.setAttribute('height','10');caret.style.cssText='display:block;flex:none;width:16px;height:10px;transform-origin:center';caret.setAttribute('aria-hidden','true');
            const chevron=doc.createElementNS('http://www.w3.org/2000/svg','path');chevron.setAttribute('d','M1 1l4 4 4-4');chevron.setAttribute('fill','none');chevron.setAttribute('stroke','currentColor');chevron.setAttribute('stroke-width','1.5');chevron.setAttribute('stroke-linecap','round');chevron.setAttribute('stroke-linejoin','round');caret.append(chevron);expander.append(caret);
            if(card.missingTotal){
              const original=card.table.querySelector('.tm-scorecard-start');
              const status=original?original.cloneNode(true):doc.createElement('div');status.classList.add('pdga-scorecard-submission-status');
              for(const icon of status.querySelectorAll('.fa-check-circle,.fa-check'))icon.remove();
              const walker=doc.createTreeWalker(status,NodeFilter.SHOW_TEXT);let node;while(node=walker.nextNode())if(/\bSubmitted\b/i.test(node.textContent))node.textContent=node.textContent.replace(/\bSubmitted\b[\s\S]*/i,'');
              const warning=doc.createElement('span');warning.className='pdga-scorecard-difference pdga-scorecard-not-submitted';warning.style.cssText='display:inline-flex;align-items:center;gap:4px;padding:2px 5px;border-radius:3px;margin-left:-5px;font-weight:600;line-height:1.25';const cross=doc.createElement('span'),warningText=doc.createElement('span');cross.textContent='✕';cross.setAttribute('aria-hidden','true');warningText.textContent='Scorecard not submitted';warning.append(cross,warningText);warning.setAttribute('aria-label','Scorecard not submitted');warning.style.marginRight='8px';const editLink=[...status.querySelectorAll('a')].find(link=>/Edit in Digital Scorecard/i.test(text(link)));if(editLink){const linkText=doc.createTreeWalker(editLink,NodeFilter.SHOW_TEXT);let leading;while(leading=linkText.nextNode()){leading.textContent=leading.textContent.replace(/^[\s\u00a0]+/u,'');if(leading.textContent)break;}let before=editLink;while(before.parentElement&&before.parentElement!==status)before=before.parentElement;status.insertBefore(warning,before);}else status.append(warning);
              if(original){original.before(status);hide(original);}else header?.append(status);added.push(status);
            }
            const representative=card===(matching.filter(item=>!item.missingTotal).at(-1)||matching.at(-1)),savedExpansion=expandedCards.get(card.table);
            let expanded=savedExpansion?.signature===card.signature&&savedExpansion.representative===representative?savedExpansion.expanded:representative;
            const show=()=>{
              for(const part of parts){if(expanded)part.removeAttribute('data-pdga-scorecard-hidden');else part.setAttribute('data-pdga-scorecard-hidden','');}
              expander.setAttribute('aria-expanded',String(expanded));expander.setAttribute('aria-label',`${expanded?'Collapse':'Expand'} scorecard kept by ${card.author}`);expander.title=expander.getAttribute('aria-label');caret.style.transform=expanded?'rotate(180deg)':'none';
            };
            hidden.push(...parts);show();
            expander.onclick=event=>{event.preventDefault();event.stopPropagation();expanded=!expanded;expandedCards.set(card.table,{signature:card.signature,representative,expanded});show();};
            const deleteButton=header?.querySelector('.tm-scorecard-delete');
            if(deleteButton){expander.style.height=deleteButton.getBoundingClientRect().height+'px';const wrapper=doc.createElement('span');wrapper.style.cssText='display:inline-flex;align-items:center;gap:14px;vertical-align:middle';deleteButton.before(wrapper);wrapper.append(expander,deleteButton);movedDeletes.push({button:deleteButton,wrapper});}
            else header?.append(expander);
            added.push(expander);
          });
          if(conflict){
            conflicts++;
            for(const card of cards)for(const value of card.values)for(let index=0;index<value.cells.length;index++){
              if(cards.some(other=>other.values.find(row=>row.name===value.name)?.cells[index]!==value.cells[index])){const cell=value.cellNodes[index];cell.classList.add('pdga-scorecard-difference');marked.push(cell);}
            }
          }
          matches+=[...versions.values()].filter(version=>version.length>1).length;
        }
      }
      if(allView)for(const section of allView.querySelectorAll('.pdga-all-division'))section.dataset.pdgaDivisionEmpty=String(!section.querySelector('table.tm-scorecard'));
      if(conflictsOnly){for(const table of tables)table.dataset.pdgaConflictsHidden=String(!conflictTables.has(table));for(const container of doc.querySelectorAll('.pdga-scorecard-stack,.tm-scorecard-list-item,.pdga-all-division'))container.dataset.pdgaConflictsHidden=String(![...container.querySelectorAll('table.tm-scorecard')].some(table=>conflictTables.has(table)));}
      status.textContent=enabled?`${matches} matching group${matches===1?'':'s'} stacked; ${conflicts} group${conflicts===1?'':'s'} with discrepancies.`:'All original scorecards shown.';
      if(conflictsOnly)status.textContent=conflictGroups?`Showing ${conflictGroups} group${conflictGroups===1?'':'s'} with conflicting scorecards.`:'No conflicting scorecards found.';
      if(layoutError)status.textContent+=' '+layoutError;
      doc.dispatchEvent(new Event('pdga-scorecards-rendered'));
      observer.observe(doc.body,{childList:true,subtree:true,characterData:true,attributes:true,attributeFilter:['class','data-deleted']});
    }
    const observer=new MutationObserver(records=>{
      if(records.every(record=>panel.contains(record.target)))return;
      clearTimeout(scheduled);scheduled=setTimeout(render,75);
    });
    const resize=()=>{clearTimeout(scheduled);scheduled=setTimeout(render,75);};
    doc.defaultView.addEventListener('resize',resize);
    doc.addEventListener('pdga-scorecard-layout',resize);
    button.onclick=async()=>{enabled=!enabled;render();try{await chrome.storage.local.set({[key]:enabled});}catch{status.textContent+=' Could not save this preference.';}};
    const changed=(changes,area)=>{if(area==='session'&&windowFilterKey&&changes[windowFilterKey]){conflictsOnly=changes[windowFilterKey].newValue===true;conflictToggle.checked=conflictsOnly;render();}if(area==='local'&&changes.preferences){controlsVisible=changes.preferences.newValue?.showScorecardStackingControls!==false;panel.style.display=controlsVisible?'flex':'none';}};
    let windowFilterKey;
    chrome.runtime?.sendMessage?.({type:'scorecard-window-filter'}).then(result=>{if(stopped||!result?.ok)return;windowFilterKey=result.key;conflictsOnly=result.enabled===true;conflictToggle.checked=conflictsOnly;render();}).catch(()=>{});
    chrome.storage.onChanged?.addListener(changed);
    chrome.storage.local.get([key,summaryKey,'preferences']).then(saved=>{if(stopped)return;enabled=saved[key]!==false;conflictToggle.checked=conflictsOnly;controlsVisible=saved.preferences?.showScorecardStackingControls!==false;summaryFields={course:saved[summaryKey]?.course!==false,layout:saved[summaryKey]?.layout!==false,colors:saved[summaryKey]?.colors!==false};applySummaryVisibility();render();}).catch(()=>render());
    if(context(address)&&globalThis.PDGAPlayTimes?.timingZone)PDGAPlayTimes.timingZone(new URL(address).pathname.match(/manager\/(\d+)/)[1],options.fetcher||fetch,layoutAbort.signal).then(zone=>{if(!stopped){doc.documentElement.dataset.pdgaTimingZone=zone;render();}}).catch(()=>{});
    if(context(address))Promise.resolve().then(()=>(options.readLayouts||loadAssignments)(address,options.fetcher||fetch,layoutAbort.signal)).then(async result=>{if(stopped)return;assignments=result;render();try{const players=await(options.readPlayers||loadPlayers)(address,result,options.fetcher||fetch,layoutAbort.signal);if(stopped)return;playerDivisions=players;render();}catch{if(stopped)return;layoutError='Some player divisions could not be verified.';render();}}).catch(error=>{if(stopped)return;layoutError=error.message;render();});
    return {refresh:render,stop(){stopped=true;all.stop();layoutAbort.abort();clearTimeout(scheduled);chrome.storage.onChanged?.removeListener(changed);doc.defaultView.removeEventListener('resize',resize);doc.removeEventListener('pdga-scorecard-layout',resize);observer.disconnect();restore();panel.remove();style.remove();colorStyle.remove();}};
  }
  globalThis.PDGAScorecardStacks={context,allContext,searchContext,describe,start,allDivisions,deleted,hasStats,stackSummary,pageSummary,loadAssignments,assignedNames,loadPlayers,playerAssignment,layoutColor,mergeMissingTotals};
})();
