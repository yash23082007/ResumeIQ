export async function extractPdf(file) {
  const pdf = await import('pdfjs-dist/build/pdf.mjs');
  pdf.GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url).toString();
  const task = pdf.getDocument({data:await file.arrayBuffer(), useWorkerFetch:false, useSystemFonts:true});
  try {
    const doc=await task.promise;
    if(doc.numPages>60) throw new Error('Choose a PDF with at most 60 pages.');
    const pages=[];
    for(let n=1;n<=doc.numPages;n++){
      const page=await doc.getPage(n);
      const {items}=await page.getTextContent();
      const lines=[];
      let row='',lastY,end;
      for(const item of items){
        if(!item.str?.trim()) continue;
        const x=item.transform[4], y=item.transform[5];
        if(row && Math.abs(y-lastY)>Math.max(2,item.height*0.45)){
          lines.push(row);
          row='';
        }
        if(row && x-end>1) row+=x-end>36?'      ':' ';
        row+=item.str;
        end=x+item.width;
        lastY=y;
      }
      if(row) lines.push(row);
      pages.push(lines.join('\n'));
      page.cleanup();
    }
    const rawText=pages.join('\n\n').trim();
    if(!rawText) throw new Error('No selectable text found. Choose a text-based PDF.');
    return {local:true,fileName:file.name,rawText:rawText.slice(0,12000),truncated:rawText.length>12000,version:1};
  } finally { await task.destroy(); }
}
