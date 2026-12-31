import {useState} from 'react';
import {exportText,latex} from '@/services/downloads';

export default function DraftExport({text,version,bullets}){
  const [message,setMessage]=useState('');
  const [busy,setBusy]=useState(false);
  async function handle(format){
    setBusy(true);
    setMessage('');
    try{
      if(['pdf','docx','txt'].includes(format)) await exportText(text,format,version);
      else {
        await navigator.clipboard.writeText(format==='latex'?latex(text):format==='bullets'?bullets:text);
        setMessage(format==='latex'?'Copied LaTeX. Compile with XeLaTeX.':'Copied to clipboard.');
      }
    }catch{setMessage('Export failed. Check browser permissions or download TXT.');}
    finally{setBusy(false);}
  }
  return <div>
    <details className="relative">
      <summary className="desk-action cursor-pointer">{busy?'Preparing…':'Export resume'}</summary>
      <div className="absolute right-0 max-sm:static z-30 grid gap-1 w-48 p-2 rounded-sm border-2 border-border-ink bg-white-panel offset-shadow">
        {Object.entries({pdf:'Download PDF',docx:'Download DOCX',txt:'Download TXT',copy:'Copy resume',bullets:'Copy bullets',latex:'Copy LaTeX'}).map(([key,label])=>
          <button key={key} type="button" className="text-left p-2 rounded-sm text-body-sm hover:bg-yellow-container disabled:opacity-50" disabled={busy||(key==='bullets'&&!bullets)}
            onClick={e=>{e.currentTarget.closest('details').open=false;handle(key)}}>{label}</button>)}
      </div>
    </details>
    {message&&<span role="status" className="text-body-sm">{message}</span>}
  </div>;
}
