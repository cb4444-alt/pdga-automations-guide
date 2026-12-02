'use strict';
const guide=document.querySelector('#guide'),contents=document.querySelector('#contents');
const sections=[];let section;
for(const node of [...guide.childNodes]){
  if(node.nodeType===1&&node.tagName==='H1'){
    section=document.createElement('details');section.className='chapter';section.id=`chapter-${sections.length+1}`;
    const title=document.createElement('summary');title.textContent=node.textContent;section.append(title);guide.insertBefore(section,node);node.remove();sections.push(section);
    const link=document.createElement('a');link.href=`#${section.id}`;link.textContent=title.textContent;
    link.onclick=()=>{document.querySelector(link.hash).open=true;};contents.append(link);
  }else if(section){section.append(node);}
}
const search=document.querySelector('#guide-search');
search.addEventListener('input',()=>{
  const query=search.value.trim().toLocaleLowerCase();let count=0;
  for(const chapter of sections){const match=!query||chapter.textContent.toLocaleLowerCase().includes(query);chapter.hidden=!match;if(query&&match)chapter.open=true;if(match)count++;}
  document.querySelector('#search-status').textContent=query?`${count} matching sections`:'';
});
document.querySelector('#expand').onclick=event=>{const open=sections.some(chapter=>!chapter.hidden&&!chapter.open);for(const chapter of sections)if(!chapter.hidden)chapter.open=open;event.currentTarget.textContent=open?'Collapse all':'Expand all';};
if(location.hash){const chapter=document.getElementById(location.hash.slice(1));if(chapter){chapter.open=true;chapter.scrollIntoView();}}
