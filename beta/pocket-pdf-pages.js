// Measure at the final paper width before opening the print dialog. Each page
// owns its ground; no negative print margins or fixed-position repetition.
export function paginatePocketPdf(doc){
 const source=doc.querySelector?.('.pocket-pdf-sheet');
 if(!source||doc.querySelector('.pocket-pdf-pages'))return [];
 const scenery=doc.querySelector('.pocket-pdf-page-scenery'),pages=doc.createElement('div');
 pages.className='pocket-pdf-pages';doc.body.append(pages);
 let body,page;
 const newPage=()=>{
  page=doc.createElement('section');page.className='pocket-pdf-page';
  body=doc.createElement('div');body.className='pocket-pdf-page-body';page.append(body);
  if(scenery)page.append(scenery.cloneNode(true));
  pages.append(page);return body;
 };
 newPage();
 const fits=()=>body.scrollHeight<=body.clientHeight+1;
 const hasContent=()=>body.children.length>1||body.children.length===1&&!(body.firstElementChild.matches('.reader-day')&&!body.firstElementChild.querySelector('.reader-day-route')?.children.length);
 // Notes are plain escaped text in the source. Split them at word boundaries,
 // preserving every character and repeating the place heading on continuation.
 function append(node,container=()=>body,continued=()=>{}){
  let host=container();host.append(node);
  if(fits())return;
  node.remove();
  if(hasContent()){newPage();continued();host=container();host.append(node);if(fits())return;node.remove();}
  const notes=[...node.querySelectorAll('.reader-note')],isParagraph=node.matches('.reader-day-note');
  if(!notes.length&&!isParagraph){host.append(node);return;}
  const text=isParagraph?node.textContent:notes.map(note=>note.textContent).join('\n\n');
  const template=node.cloneNode(true),tags=template.querySelector('.reader-place-tags')?.cloneNode(true);
  template.querySelectorAll('.reader-note,.reader-place-tags').forEach(note=>note.remove());
  let rest=text,first=true;
  while(rest.length){
   const fragment=template.cloneNode(true);
   if(!first)fragment.querySelector('.reader-stop-meta')?.remove();
   const note=isParagraph?fragment:doc.createElement('p');if(!isParagraph){note.className='reader-note';(fragment.querySelector('.reader-stop-copy,.reader-ticket-main')||fragment.querySelector('div')||fragment).append(note);}
   host=container();host.append(fragment);
   let low=0,high=rest.length;
   while(low<high){const mid=Math.ceil((low+high)/2);note.textContent=rest.slice(0,mid);if(fits())low=mid;else high=mid-1;}
   let count=low;
   if(count<rest.length){const boundary=rest.lastIndexOf(' ',count);if(boundary>count*.65)count=boundary+1;}
   // Heading and minimum note line always fit a fresh page at our bounded type
   // sizes. Keep a hard progress guard for unsupported measuring environments.
   if(!count){fragment.remove();if(hasContent()){newPage();continued();continue;}count=Math.min(200,rest.length);host.append(fragment);}
   note.textContent=rest.slice(0,count);rest=rest.slice(count);first=false;
   if(!rest&&tags){const owner=fragment.querySelector('.reader-stop-copy')||fragment;owner.append(tags);if(!fits()){tags.remove();newPage();continued();append(tags,container,continued);}}
   if(rest){newPage();continued();}
  }
 }
 for(const child of [...source.children]){
  if(child.matches('.pocket-theme-ground'))continue;
  if(!child.matches('.pocket-pdf-content')){append(child.cloneNode(true));continue;}
  for(const block of [...child.children]){
   if(block.matches('.pocket-pdf-days')){
    for(const day of block.children){
     const heading=day.querySelector('.reader-day-heading'),route=day.querySelector('.reader-day-route');let frame,routeHost;
     const start=(continuation=false)=>{
      frame=day.cloneNode(false);const head=heading.cloneNode(true);if(continuation){const label=head.querySelector('.reader-day-date p');if(label)label.textContent+=' · continued';}
      const content=doc.createElement('div');content.className='reader-day-content';routeHost=route.cloneNode(false);content.append(routeHost);frame.append(head,content);body.append(frame);
     };
     // Avoid stranding a day heading without a stop beneath it.
     start();const probe=route.firstElementChild?.cloneNode(true);if(probe)routeHost.append(probe);
     if(!fits()&&body.children.length>1){frame.remove();newPage();start();}probe?.remove();
     const continueDay=()=>start(true);
     const note=day.querySelector('.reader-day-note');if(note)append(note.cloneNode(true),()=>routeHost,continueDay);
     for(const item of route.children)append(item.cloneNode(true),()=>routeHost,continueDay);
    }
   }else if(block.matches('.pocket-pdf-overview')){
    let intro=block.querySelector(':scope>header')?.cloneNode(true);
    const withIntro=node=>{if(!intro)return node;const group=doc.createElement('section');group.className='pocket-pdf-overview';group.append(intro,node);intro=null;return group;};
    for(const item of block.children){
     if(item.matches('header'))continue;
     if(item.matches('.pocket-pdf-map-grid')){
      const panels=[...item.children],columns=item.classList.contains('is-clustered')?2:1;
      for(let index=0;index<panels.length;index+=columns){const row=item.cloneNode(false);row.classList.remove('is-small-gallery');for(const panel of panels.slice(index,index+columns))row.append(panel.cloneNode(true));append(withIntro(row));}
     }else if(item.matches('.pocket-pdf-map-key')){
      for(let index=0;index<item.children.length;index+=2){const row=item.cloneNode(false);row.classList.add('pocket-pdf-map-key-row');for(const entry of [...item.children].slice(index,index+2))row.append(entry.cloneNode(true));append(row);}
     }else append(withIntro(item.cloneNode(true)));
    }
   }else append(block.cloneNode(true));
  }
 }
 source.remove();scenery?.remove();doc.body.dataset.pdfPaginated='';
 return [...pages.children];
}
