export function downloadBlob(blob,name){
  const a=document.createElement('a');
  a.href=URL.createObjectURL(blob);
  a.download=name;
  a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),30000);
}

function heading(line){
  return /^[A-Z][A-Z &/-]{2,45}$/.test(line.trim());
}

export function latex(text){
  const symbols={'\\':'\\textbackslash{}','~':'\\textasciitilde{}','^':'\\textasciicircum{}','•':'\\textbullet{}'};
  const body=text.split('\n').map((line,i)=>{
    const safe=line.replace(/[\\{}%$#&_~^•]/g,c=>symbols[c]||'\\'+c);
    if(i===0) return '{\\Large\\bfseries '+safe+'}\\par';
    return heading(line)?'\\section*{'+safe+'}':safe+'\\par';
  });
  return ['\\documentclass[10pt]{article}','\\usepackage[margin=0.75in]{geometry}',
    '\\usepackage{fontspec}','\\setlength{\\parindent}{0pt}','\\setlength{\\parskip}{4pt}',
    '\\pagestyle{empty}','\\begin{document}',...body,'\\end{document}'].join('\n');
}

export async function exportText(text,format,version){
  const filename='resume-v'+version+'.'+format;
  if(format==='txt') return downloadBlob(new Blob([text],{type:'text/plain;charset=utf-8'}),filename);
  if(format==='docx'){
    const {Document,Packer,Paragraph,TextRun}=await import('docx');
    const children=text.split('\n').map((line,i)=>new Paragraph({
      spacing:{after:60},children:[new TextRun({text:line,bold:!i||heading(line),size:!i?32:21})],
    }));
    const doc=new Document({sections:[{children}]});
    return downloadBlob(await Packer.toBlob(doc),filename);
  }
  const [{default:pdfMake},{default:fonts}]=await Promise.all([import('pdfmake/build/pdfmake'),import('pdfmake/build/vfs_fonts')]);
  const content=text.split('\n').map((line,i)=>({
    text:line||' ',bold:!i||heading(line),fontSize:!i?17:heading(line)?11:10,margin:[0,0,0,4],
  }));
  pdfMake.createPdf({content,pageMargins:42,defaultStyle:{lineHeight:1.15}},undefined,undefined,fonts).download(filename);
}

// Share only scores. Never copy the applicant's name, resume or answers to the image.
export function exportScores(title,score,rows){
  const canvas=document.createElement('canvas');
  canvas.width=1200;canvas.height=630;
  const ctx=canvas.getContext('2d');
  ctx.fillStyle='#FAFAF8';ctx.fillRect(0,0,1200,630);
  ctx.fillStyle='#111';ctx.fillRect(56,56,104,84);
  ctx.fillStyle='white';ctx.font='bold 46px monospace';ctx.fillText('IQ',80,113);
  ctx.fillStyle='#111';ctx.font='bold 40px sans-serif';ctx.fillText('ResumeIQ',185,113);
  ctx.font='bold 64px sans-serif';ctx.fillText(title,56,240,1090);
  ctx.font='bold 102px monospace';ctx.fillText(score,56,415,460);
  rows.forEach(([label,value],i)=>{
    const y=304+i*54;
    ctx.fillStyle='#111';ctx.font='26px monospace';ctx.fillText(label,570,y+25,265);
    ctx.fillRect(850,y,225,32);
    ctx.fillStyle='#F4D45E';ctx.fillRect(854,y+4,217*value/100,24);
    ctx.fillStyle='#111';ctx.fillText(value,1090,y+25);
  });
  ctx.font='24px monospace';ctx.fillText('Practice score  /  heuristic estimate',56,574);
  canvas.toBlob(blob=>downloadBlob(blob,'resumeiq-scorecard.png'));
}
