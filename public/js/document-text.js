// Free, on-demand browser processing. This module is never loaded by uploads.
import { extractItinerary } from './importer.js';

export const MAX_DOCUMENT_TEXT = 200000;
const MAX_PAGES = 100, MAX_OCR_PAGES = 10, MAX_PIXELS = 8000000;
const aborted = signal => { if (signal?.aborted) throw new DOMException('Reading cancelled', 'AbortError'); };
const abortable=(promise,signal)=>new Promise((resolve,reject)=>{
  const abort=()=>reject(new DOMException('Reading cancelled','AbortError'));
  if(signal?.aborted){abort();return;}
  signal?.addEventListener('abort',abort,{once:true});
  Promise.resolve(promise).then(resolve,reject).finally(()=>signal?.removeEventListener('abort',abort));
});
const local = path => new URL(path, location.origin).href;
let library;
async function loadOcr() {
  if (globalThis.Tesseract) return globalThis.Tesseract;
  library ??= new Promise((resolve,reject) => {
    const script=document.createElement('script');
    script.src='/vendor/tesseract/tesseract.min.js';
    script.onload=()=>resolve(globalThis.Tesseract);
    script.onerror=()=>{library=null;script.remove();reject(new Error('The text reader could not load. Check your connection and retry.'));};
    document.head.append(script);
  });
  return library;
}

function pageText(items) {
  let text='',lastY=null;
  for(const item of items){
    if(typeof item.str!=='string')continue;
    const y=item.transform?.[5];
    if(lastY!==null&&Math.abs(y-lastY)>4&&!text.endsWith('\n'))text+='\n';
    text+=item.str+(item.hasEOL?'\n':' ');lastY=y;
    if(text.length>MAX_DOCUMENT_TEXT)break;
  }
  return text.trim();
}

export async function extractDocumentText(file,{signal,onProgress=()=>{}}={}) {
  if(!file.size||file.size>10485760)throw new Error('Choose a document of 10 MB or less.');
  aborted(signal);
  let worker,creation,task,ocrCount=0;
  const cancel=()=>{void worker?.terminate().catch(()=>{});void task?.destroy().catch(()=>{});};
  signal?.addEventListener('abort',cancel,{once:true});
  const recognise=async image=>{
    aborted(signal);
    if(!worker){
      onProgress('Loading the free image text reader…');
      const Tesseract=await abortable(loadOcr(),signal);aborted(signal);
      creation=Tesseract.createWorker('eng',1,{
        workerPath:local('/vendor/tesseract/worker.min.js'),workerBlobURL:false,
        corePath:local('/vendor/tesseract-core/'),langPath:local('/vendor/tesseract-data'),
        logger:m=>{if(m.status==='recognizing text')onProgress(`Reading image text… ${Math.round(m.progress*100)}%`);},
      });
      worker=await abortable(creation,signal);aborted(signal);
    }
    const {data}=await abortable(worker.recognize(image),signal);aborted(signal);ocrCount++;
    return data.text||'';
  };
  try {
    if(file.type==='application/vnd.openxmlformats-officedocument.wordprocessingml.document'){
      onProgress('Reading document text…');
      const text=await extractItinerary(file,{signal});
      return {text:text.slice(0,MAX_DOCUMENT_TEXT),method:'docx',pages:1,truncated:text.length>MAX_DOCUMENT_TEXT};
    }
    if(file.type==='image/jpeg'||file.type==='image/png'){
      const url=URL.createObjectURL(file),image=new Image();
      try{
        image.src=url;await abortable(image.decode(),signal);aborted(signal);
        if(image.naturalWidth*image.naturalHeight>40000000)throw new Error('This image is too large to read safely. Use a smaller copy.');
        const scale=Math.min(1,Math.sqrt(MAX_PIXELS/(image.naturalWidth*image.naturalHeight)));
        const canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(image.naturalWidth*scale));canvas.height=Math.max(1,Math.round(image.naturalHeight*scale));
        const context=canvas.getContext('2d');context.fillStyle='#fff';context.fillRect(0,0,canvas.width,canvas.height);context.drawImage(image,0,0,canvas.width,canvas.height);
        const text=await recognise(canvas);canvas.width=canvas.height=0;
        return {text:text.slice(0,MAX_DOCUMENT_TEXT),method:'ocr',pages:1,truncated:text.length>MAX_DOCUMENT_TEXT};
      }finally{URL.revokeObjectURL(url);image.src='';}
    }
    if(file.type!=='application/pdf')throw new Error('The reader supports PDF, DOCX, JPEG and PNG.');
    onProgress('Opening PDF…');
    const pdfjs=await abortable(import('/vendor/pdfjs-dist/pdf.mjs'),signal);aborted(signal);
    pdfjs.GlobalWorkerOptions.workerSrc='/vendor/pdfjs-dist/pdf.worker.mjs';
    task=pdfjs.getDocument({data:await file.arrayBuffer(),isEvalSupported:false,cMapUrl:'/vendor/pdfjs-dist/cmaps/',cMapPacked:true,standardFontDataUrl:'/vendor/pdfjs-dist/standard_fonts/',useWasm:false});
    const pdf=await abortable(task.promise,signal);aborted(signal);
    let text='',truncated=pdf.numPages>MAX_PAGES,pages=0;
    for(let i=1;i<=Math.min(pdf.numPages,MAX_PAGES);i++){
      aborted(signal);onProgress(`Reading PDF page ${i} of ${pdf.numPages}…`);
      const page=await pdf.getPage(i);
      try{
        let extracted=pageText((await page.getTextContent()).items);
        if(!extracted.trim()){
          if(ocrCount>=MAX_OCR_PAGES){truncated=true;break;}
          const view=page.getViewport({scale:2}),scale=2*Math.min(1,Math.sqrt(MAX_PIXELS/(view.width*view.height)));
          const viewport=page.getViewport({scale}),canvas=document.createElement('canvas');
          canvas.width=Math.ceil(viewport.width);canvas.height=Math.ceil(viewport.height);
          await page.render({canvasContext:canvas.getContext('2d'),viewport,background:'#fff'}).promise;
          extracted=await recognise(canvas);canvas.width=canvas.height=0;
        }
        text+=`${text?'\n\n':''}[Page ${i}]\n${extracted}`;pages=i;
        if(text.length>MAX_DOCUMENT_TEXT){text=text.slice(0,MAX_DOCUMENT_TEXT);truncated=true;break;}
      }finally{page.cleanup();}
    }
    return {text,method:ocrCount?'pdf+ocr':'pdf',pages:Math.max(1,pages),truncated};
  }catch(error){
    aborted(signal);
    if(error.name==='PasswordException')throw new Error('This PDF is password protected. Use an unlocked copy to read its text.');
    if(error.message?.startsWith('This ')||error.message?.startsWith('The text reader'))throw error;
    throw new Error('Could not read this document. Try a clearer image or save a fresh PDF/DOCX copy.');
  }finally{
    signal?.removeEventListener('abort',cancel);
    if(worker)await worker.terminate().catch(()=>{});
    else if(creation)void creation.then(w=>w.terminate()).catch(()=>{});
    await task?.destroy().catch(()=>{});
  }
}
