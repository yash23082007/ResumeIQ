import {useEffect,useRef,useState} from 'react';
import api,{resumeAPI,exportAPI,getApiErrorMessage} from '@/services/api';
import {downloadBlob} from '@/services/downloads';
import {writeSession} from '@/services/session';

export default function ResumeActions({resume,close,refresh,initial='Options'}){
  const dialog=useRef(null);
  const [action,select]=useState(initial);
  const [name,setName]=useState(resume.fileName);
  const [token,setToken]=useState('');
  const [busy,setBusy]=useState(false);
  const [error,fail]=useState('');
  useEffect(()=>{dialog.current.showModal()},[]);
  async function run(operation){
    if(busy)return;
    setBusy(true);fail('');
    try {
      const path='/resumes/'+resume.id;
      if(['pdf','docx','txt'].includes(operation)){
        const {data}=await exportAPI.resumeFile(resume.id,operation);
        return downloadBlob(data,resume.fileName.replace(/\.(txt|pdf|docx)$/i,'')+'-v'+resume.version+'.'+operation);
      }
      if(operation==='Share'){
        const {data}=await api.post('/share/resume/'+resume.id,{expiresInHours:24});
        return setToken(data.data.token);
      }
      if(operation==='Revoke'){
        await api.delete('/share/'+token);
        setToken('');select('Options');return;
      }
      if(operation==='Rename') await api.patch(path,{name});
      if(operation==='Duplicate') await api.post(path+'/duplicate');
      if(operation==='Set default') await api.post(path+'/default');
      if(operation==='Delete'){
        await resumeAPI.delete(resume.id);
        for(const m of ['roast','improve','interview']){
          for(const key of ['work','result']) writeSession(key+':/'+m+'/'+resume.id,null);
        }
      }
      refresh();close();
    }catch(e){fail(getApiErrorMessage(e))}
    finally{setBusy(false)}
  }
  return <dialog className="m-auto bg-white-panel p-6 rounded-md border-2 offset-shadow backdrop:bg-ink-primary/40 w-[min(92vw,400px)]" ref={dialog}
    aria-labelledby="action-title" onCancel={e=>{if(busy)e.preventDefault();else close()}}>
    <div className="grid gap-4">
      <h2 id="action-title" className="font-headline text-headline-md break-all">{action} · {resume.fileName} · v{resume.version}</h2>
      <fieldset disabled={busy} className="grid gap-2">
        {action==='Options'&&<>
          <button className="desk-action" onClick={()=>select('Rename')}>Rename</button>
          <button className="desk-action" onClick={()=>run('Duplicate')}>Duplicate</button>
          <button className="desk-action" disabled={resume.isDefault} onClick={()=>run('Set default')}>{resume.isDefault?'Default resume':'Set default'}</button>
          <button className="desk-action" onClick={()=>select('Delete')}>Delete</button>
        </>}
        {['Options','Export'].includes(action)&&<>
          <div className="flex gap-2 flex-wrap">
            {['pdf','docx','txt'].map(f=><button key={f} className="desk-action" onClick={()=>run(f)}>Download {f.toUpperCase()}</button>)}
          </div>
          <button className="desk-action" onClick={()=>select('Share')}>Share</button>
        </>}
        {action==='Rename'&&<form className="grid gap-2" onSubmit={e=>{e.preventDefault();run('Rename')}}>
          <label>Version name<input className="border-2 p-2 w-full rounded-sm" required maxLength={255} value={name} onChange={e=>setName(e.target.value)}/></label>
          <button className="desk-action" disabled={!name.trim()}>Save name</button>
        </form>}
        {action==='Delete'&&<>
          <p>Delete this version, its analyses and its review links permanently? Other versions will remain available.</p>
          <button className="p-2 border rounded-sm bg-error-container text-on-error-container" onClick={()=>run('Delete')}>Delete version</button>
        </>}
        {action==='Share'&&(token?<><input className="p-2 border rounded-sm" aria-label="Read-only link" readOnly value={window.location.origin+'/share/'+token} onFocus={e=>e.target.select()}/>
          <button className="desk-action" onClick={()=>run('Revoke')}>Revoke link</button></>:<>
          <p>Anyone with this link can read the full resume for 24 hours.</p>
          <button className="desk-action" onClick={()=>run('Share')}>Create link</button>
        </>)}
        <button className="desk-action" onClick={close}>{busy?'Working…':'Close'}</button>
      </fieldset>
      {error&&<p role="alert">{error}</p>}
    </div>
  </dialog>;
}
