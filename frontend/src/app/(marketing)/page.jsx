'use client';

import {Mic,UserRound,ArrowLeft as IconArrowLeft, FileUp as IconFileUp, Flame as IconFlame, Folder as IconFolder, House as IconHouse, SlidersHorizontal as IconSlidersHorizontal, WandSparkles as IconWandSparkles} from 'lucide-react';
import {useCallback,useContext, useEffect, useRef, useState} from 'react';
import {useRouter} from 'next/navigation';
import Link from 'next/link';
import {
  X, ArrowUpRight, Download,
  Link2, Menu
} from 'lucide-react';
import {AuthContext} from '@/context/AuthContext';
import api, {authAPI, resumeAPI, exportAPI, getApiErrorMessage} from '@/services/api';
import {sampleResult, sampleFeedback} from '@/services/sample';
import {Review, Improve, Interview} from '@/components/ReviewTools';
import {PixelClusterLeft, PixelPillar, PixelClusterRight} from '@/components/PixelArt';

import {localReview,matchSkills,skillPassage} from '@/services/review.mjs';
import {readSession,writeSession} from '@/services/session';
import AccountOptions from '@/components/AccountOptions';

const SAMPLE_JD = 'Senior Backend Engineer — Python, FastAPI, PostgreSQL, AWS. 5+ years experience building scalable services.';

const modes = [
  {
    id:'roast', title:'Roast my resume', tag:'BE HONEST.', cta:'Get brutally honest feedback',
    icon:<IconFlame size={20} aria-hidden="true" />, iconBox:'bg-orange-accent text-ink-primary',
    selected:'bg-orange-container', meta:['02 / RESUME REVIEW','Let\u2019s be brutally honest.','Good resumes get noticed. Great resumes make an impression. Let\u2019s see where yours stands.']
  },
  {
    id:'improve', title:'Improve my resume', tag:'MAKE IT BETTER.', cta:'Refine my resume',
    icon:<IconWandSparkles size={20} aria-hidden="true" />, iconBox:'bg-yellow-accent text-ink-primary',
    selected:'bg-yellow-container', meta:['03 / RESUME REFINEMENT','Make every word count.','Review the suggestions. Keep what works. Reject what doesn\u2019t.']
  },
  {
    id:'interview/questions', title:'AI interview', tag:'GET INTERVIEW READY.', cta:'Start practicing', free:true,
    icon:<Mic size={20} aria-hidden="true"/>, iconBox:'bg-lavender-accent text-white-panel',
    selected:'bg-lavender-container', meta:['04 / INTERVIEW PRACTICE','Ready for the real conversation?','Practice answering questions that bring your experience to life.']
  }
];

const providerNames = {groq:'Groq',gemini:'Gemini',openrouter:'OpenRouter'};

export default function ReviewDesk(){
  const router = useRouter();
  const {user, login, logout, authLoading} = useContext(AuthContext);
  const [modal, show] = useState('');
  const [register, setRegister] = useState(false);
  const [resume, setResume] = useState(null);
  const [text, edit] = useState('');
  const [mode, choose] = useState('');
  const [result, setResult] = useState(null);
  const [job, setJob] = useState('');
  const [jdOpen, setJdOpen] = useState(false);
  const ats=job.trim()?matchSkills(text,job):null;
  const [gap,setGap]=useState('');
  const [retryImprove,setRetryImprove]=useState(false);
  const [generation,bump]=useState(0);
  const [focus,setFocus]=useState('');
  const work=useRef(null);
  const remember=useCallback(value=>{
    work.current=value;
    writeSession('work:'+window.location.pathname,value);
  },[]);
  const [pendingPersona,setPendingPersona]=useState('');
  function attach(value){
    setJob(value);setGap('');writeSession('job',value);
  }
  function inspectSkill(name){
    setExtractedOpen(true);setGap(name);
    requestAnimationFrame(()=>{
      const area=document.querySelector('[aria-label="Extracted resume text"]');
      if(!area) return;
      const passage=skillPassage(text,name);
      const start=text.indexOf(passage);
      area.focus();area.setSelectionRange(start,start+passage.length);
      area.scrollIntoView({block:'center'});
    });
  }
  const [busy, wait] = useState('');
  const [error, fail] = useState('');
  const [drag, setDrag] = useState(false);
  const [key, setKey] = useState('');
  const [providers, status] = useState(null);
  const [shares, setShares] = useState({});
  const [extractedOpen, setExtractedOpen] = useState(true);
  const [persona, setPersona] = useState('staff');
  const [quickQuery, setQuickQuery] = useState('');
  const [parseStep, setParseStep] = useState(-1); // -1 idle, 0..2 during upload
  const fileInput = useRef(null), dialog = useRef(null), output = useRef(null), stepTimer = useRef(null);
  const [pendingFile, setPendingFile] = useState(null);
  const options = key ? {headers:{'X-Groq-Key':key}} : {};
  const configured = (providers||[]).filter(p=>p.configured).map(p=>providerNames[p.provider]||p.provider);
  const providerName = key ? 'Groq' : configured.length>1 ? configured.slice(0,-1).join(', ')+' or '+configured.at(-1) : configured[0]||'the configured provider';
  const dirty = resume && text!==resume.rawText;
  const canContinue = !!(resume && mode && text.trim() && !busy && !authLoading);
  const initials = (user?.email||'?').slice(0,2).toUpperCase();

  useEffect(()=>{
    let active = true;
    function refresh(){
      api.get('/providers',key?{headers:{'X-Groq-Key':key}}:{}).then(({data})=>{if(active)status(data)})
        .catch(()=>{if(active)status([])});
    }
    refresh();
    const timer = setInterval(refresh,30000);
    return ()=>{active=false;clearInterval(timer)};
  },[key,busy]);

  useEffect(()=>{
    if(modal) {
      dialog.current.showModal();
      dialog.current.querySelector('input[type="search"]')?.focus();
    }
    else dialog.current.close();
  },[modal]);

  useEffect(()=>{
    if(result) window.scrollTo({top:0});
  },[result]);

  // ⌘K / Ctrl+K quick switcher
  useEffect(()=>{
    function onKey(e){
      if((e.metaKey||e.ctrlKey) && e.key.toLowerCase()==='k'){ e.preventDefault(); setQuickQuery(''); openModal('Quick switch'); }
    }
    window.addEventListener('keydown',onKey);
    return ()=>window.removeEventListener('keydown',onKey);
  },[]);

  useEffect(()=>{
    if(error && !modal) document.querySelector('main [role="alert"]')?.scrollIntoView({block:'nearest'});
  },[error,modal]);

  function endParseSteps(){
    (stepTimer.current||[]).forEach(clearTimeout);
    stepTimer.current=null;
    setParseStep(-1);
  }

  function open(doc, preserveSelection=false){
    setRetryImprove(false);
    setResume(doc);
    edit(doc?.rawText || '');
    setResult(null);
    if(!preserveSelection) choose('');
    setGap('');setFocus('');
    if(!doc.local&&readSession('local')){
      writeSession('local',null);writeSession('result:/roast/local',null);
    }
    if(doc.local) {choose('roast');writeSession('local',doc);}
    setExtractedOpen(true);
    show('');
    fail('');
    window.history.replaceState(null,'',doc?.id?'/?resume='+encodeURIComponent(doc.id):'/');
    window.scrollTo(0,0);
  }

  function resetDesk(){
    setResume(null); edit(''); setResult(null); choose(''); setGap(''); fail('');
    writeSession('local',null);writeSession('result:/roast/local',null);
    window.history.replaceState(null,'','/');
  }

  useEffect(()=>{
    if(authLoading) return;
    let active=true;
    async function restore(){
      const path=window.location.pathname;
      const route=path.match(/^\/(roast|improve|interview)\/([\w-]+)$/);
      const id=route?.[2]||new URLSearchParams(window.location.search).get('resume');
      const jd=readSession('job')||'';
      setJob(jd);setJdOpen(!!jd);
      if(!id||!/^[\w-]+$/.test(id)) return;
      let doc;
      if(id==='sample'){
        const res=await fetch('/sample-resume.txt');
        doc={sample:true,fileName:'sample_resume.txt',version:1,rawText:await res.text()};
      }else if(id==='local') doc=readSession('local');
      else if(user) doc=(await resumeAPI.get(id)).data;
      else {fail('Sign in to open this saved resume.');return}
      if(!active) return;
      if(!doc){fail('This private session expired. Choose the PDF again.');return}
      if(!route){open(doc);return}
      const m=route[1]==='interview'?'interview/questions':route[1];
      const cache=readSession('result:'+path);
      const valid=cache&&cache.owner===(user?.id||null)&&cache.text===doc.rawText&&cache.job===jd;
      setResume(doc);edit(doc.rawText);choose(m);
      setExtractedOpen(false);
      if(valid){
        setPersona(cache.persona);setFocus(cache.focus);
        work.current=readSession('work:'+path);
        setResult(cache.data);
      }else if(doc.sample) setResult(sampleResult(m,'staff'));
      else if(doc.local&&m==='roast') setResult(localReview(doc.rawText));
      else fail('Choose Continue to run a fresh review for this resume.');
    }
    restore().catch(()=>{if(active) fail('Could not open this resume.')});
    return ()=>{active=false};
  },[authLoading,user]);

  async function run(label,action,propagate=false){
    if(busy) return;
    wait(label);fail('');
    try{await action()}catch(e){if(propagate) throw e;fail(getApiErrorMessage(e))}
    finally{endParseSteps();wait('')}
  }

  function openModal(name){fail('');show(name)}
  function close(){setPendingFile(null);show('');fail('')}
  function authenticate(event){
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    run(register?'Creating account':'Signing in', async()=>{
      const {data} = await authAPI[register?'register':'login'](fields.get('email'),fields.get('password'));
      login(data.user);
      const file = pendingFile;
      close();
      if(file) await upload(file);
    });
  }
  function select(file){
    if(!file||busy) return;
    if(!file.size){fail('This file is empty. Choose a resume with text.');return;}
    if(file.size>10*1024**2 || !/\.(pdf|docx|txt)$/i.test(file.name)){
      fail('Choose a PDF, DOCX or TXT file up to 10 MB.');return;
    }
    if(!user&&/\.pdf$/i.test(file.name)){
      run('Reading PDF in this browser',async()=>{
        const {extractPdf}=await import('@/services/localPdf');
        open(await extractPdf(file));
        setExtractedOpen(false);
      });
      return;
    }
    if(!user){setPendingFile(file);setRegister(true);openModal('Sign in');return}
    setParseStep(0);
    (stepTimer.current||[]).forEach(clearTimeout);
    stepTimer.current = [
      setTimeout(()=>setParseStep(1),220),
      setTimeout(()=>setParseStep(2),440),
      setTimeout(()=>{ setParseStep(-1); stepTimer.current=null; },680),
    ];
    run('Reading resume',()=>upload(file));
  }
  async function useSample(){
    await run('Loading sample',async()=>{
      const response=await fetch('/sample-resume.txt');
      if(!response.ok) throw new Error('Could not load the sample resume. Try again.');
      const rawText=await response.text();
      if(user) return upload(new File([rawText],'sample_resume.txt',{type:'text/plain'}));
      open({sample:true,fileName:'sample_resume.txt',rawText,version:1},true);
      setExtractedOpen(false);
    });
  }
  async function upload(file){open((await resumeAPI.upload(file)).data,true)}
  function selectMode(next){
    if(mode!==next) setResult(null);
    choose(next);
    if(next==='interview/questions') setJdOpen(true);
    if(!resume) document.getElementById('upload-area')?.scrollIntoView({block:'center'});
  }
  async function save(){
    if(text===resume.rawText)return resume;
    const {data} = await api.post('/resumes/'+resume.id+'/corrections',{rawText:text});
    setResume(data);
    window.history.replaceState(null,'','/?resume='+data.id);
    return data;
  }
  function generate(nextMode, selectedPersona=persona, quote='', finding=-1, fresh=false){
    const m = nextMode || mode;
    if(!m||busy||!resume||!text.trim()) return;
    if(m===mode&&result&&!fresh&&selectedPersona===persona) return;
    if(resume.local&&m!=='roast'){fail('Save your resume to use AI edits or interviews.');return}
    setRetryImprove(false);
    const label=m==='roast'?'Reviewing resume':m==='improve'?'Preparing edits':'Preparing interview';
    run(label,async()=>{
      let doc=resume,data;
      if(resume.sample) data=sampleResult(m,selectedPersona);
      else if(resume.local){
        doc={...resume,rawText:text};
        writeSession('local',doc);setResume(doc);
        data=localReview(text);
      }else{
        doc=await save();
        const body={jobDescription:job};
        if(m==='improve') body.fresh=fresh;
        if(m.startsWith('interview')) body.persona=selectedPersona;
        try{
          data=(await api.post('/resumes/'+doc.id+'/'+m,body,options)).data;
        }catch(e){
          if(m==='improve')setRetryImprove(true);
          throw e;
        }
      }
      const path='/'+m.split('/')[0]+'/'+(doc.id||(doc.local?'local':'sample'));
      window.history.replaceState(null,'',path+(finding>=0?'?focus='+finding:''));
      work.current=null;
      writeSession('work:'+path,null);
      writeSession('result:'+path,{owner:user?.id||null,job,text,data,persona:selectedPersona,focus:quote});
      choose(m);setPersona(selectedPersona);setFocus(quote);bump(n=>n+1);setResult(data);
    });
  }
  function switchPersona(next){
    if(next===persona) return;
    if(Object.values(work.current?.answers||{}).some(a=>a.trim())){
      setPendingPersona(next);show('Restart interview?');return;
    }
    generate('interview/questions',next);
  }
  function backToDesk(){
    setResult(null);fail('');setRetryImprove(false);
    window.history.replaceState(null,'',resume?.id?'/?resume='+resume.id:'/');
  }
  function saveLocal(){
    const file=new File([text],resume.fileName.replace(/\.pdf$/i,'.txt'),{type:'text/plain'});
    if(user) run('Saving resume',()=>upload(file));
    else {setRegister(false);setPendingFile(file);openModal('Sign in')}
  }
  function download(format){
    run('Preparing download',async()=>{
      const {data}=await exportAPI.resumeFile(resume.id,format);
      const a=document.createElement('a');
      a.href=URL.createObjectURL(data);
      a.download='resume-v'+resume.version+'.'+format;
      a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);
    });
  }
  async function sharing(){
    if(shares[resume.id]){
      await run('Updating link',async()=>{
        await api.delete('/share/'+shares[resume.id]);
        setShares({...shares,[resume.id]:null});
      });
      return;
    }
    if(window.confirm('Anyone with this link can read your full resume for 24 hours. Create link?')){
      await run('Updating link',async()=>{
        const {data}=await api.post('/share/resume/'+resume.id,{expiresInHours:24});
        setShares({...shares,[resume.id]:data.data.token});
      });
    }
  }
  const share = shares[resume?.id];
  const fileExt = (resume?.fileName||'').split('.').pop()?.toUpperCase() || 'FILE';

  const message = <div aria-live="polite" className="flex flex-col gap-gutter-sm mt-gutter-lg">
    {busy && <p className="bg-lavender-container border border-lavender-accent text-on-lavender-container rounded-sm px-gutter-md py-2 font-label text-label-sm inline-flex items-center gap-2 w-fit"><span className="eq-bar inline-block w-1 h-3 bg-lavender-accent"/>{busy}…</p>}
    {error&&retryImprove&&resume&&!result?.suggestions&&<button className="desk-action" onClick={()=>generate('improve',persona,'',-1,true)}>Regenerate Edits</button>}
    {error && <p role="alert"  className="bg-error-container border border-error text-on-error-container rounded-sm px-gutter-md py-2 font-body text-body-sm w-fit">{error}</p>}
  </div>;

  const navLinks = <>
    <Link href="/" aria-current="page" onClick={e=>{e.preventDefault();backToDesk();choose('');close()}} className="px-gutter-sm py-1.5 rounded-sm bg-white-panel border border-border-ink offset-shadow-sm font-label text-label-sm text-ink-primary">Home</Link>
    <Link href="/dashboard" className="px-gutter-sm py-1.5 rounded-sm font-label text-label-sm text-secondary-text hover:text-ink-primary transition-colors">My Resumes</Link>
  </>;

  const activeMode = modes.find(m=>m.id===mode);

  return <div className="min-h-screen bg-warm-bg text-ink-primary font-body flex flex-col pb-20 md:pb-0">
    {/* Top navigation */}
    <header className="relative z-20 max-w-6xl w-full mx-auto px-gutter-md md:px-gutter-lg h-16 flex items-center justify-between">
      <div className="flex items-center gap-gutter-lg">
        <Link href="/" onClick={e=>{e.preventDefault();backToDesk();choose('');close()}} className="flex items-center gap-gutter-sm" aria-label="ResumeIQ home">
          <span className="w-8 h-8 rounded-sm bg-ink-primary text-white-panel border-2 border-border-ink flex items-center justify-center font-mono text-label-lg font-bold">IQ</span>
          <span className="font-headline text-title-md text-ink-primary">ResumeIQ</span>
        </Link>
        <nav aria-label="Primary" className="hidden md:flex items-center gap-gutter-md">{navLinks}</nav>
      </div>
      <div className="relative flex items-center gap-gutter-sm">
        <button type="button" aria-label="Open quick switcher" onClick={()=>{setQuickQuery('');openModal('Quick switch')}}
          className="hidden sm:inline-flex items-center gap-1.5 px-4 py-1.5 rounded-sm bg-white-panel border border-border-ink offset-shadow-sm font-mono text-label-sm text-secondary-text hover:text-ink-primary hover:bg-yellow-container">
          <span>Jump to...</span><kbd className="px-1 py-0.5 rounded-sm bg-light-grey border border-border-ink text-ink-primary">⌘K</kbd>
        </button>
        {authLoading?<span className="w-24 h-9 bg-light-grey rounded-full animate-pulse" aria-label="Loading account"/>:<>
        <Link href={user?'/settings':'/auth'} aria-label="Account settings" className="flex items-center gap-gutter-xs px-2 py-1 rounded-full bg-white-panel border border-border-ink offset-shadow-sm hover:bg-light-grey transition-colors">
          <span className="w-7 h-7 rounded-full bg-lavender-container text-on-lavender-container border border-lavender-accent flex items-center justify-center font-mono text-label-sm font-bold">{user?initials:<UserRound size={16}/>}</span>
          <span className="hidden sm:inline font-label text-label-sm text-ink-primary pr-1">{user?user.privacySettings?.fullName||user.email.split('@')[0]:'Account'}</span>
        </Link>
        {!user && <button type="button" onClick={()=>{setRegister(false);openModal('Sign in')}} className="px-gutter-md py-2 rounded-sm bg-ink-primary text-white-panel border border-border-ink font-label text-label-sm hover:opacity-90">Sign in</button>}</>}
        <button type="button" aria-label="Open menu" onClick={()=>openModal('Menu')} className="md:hidden w-10 h-10 rounded-sm bg-white-panel border border-border-ink flex items-center justify-center"><Menu size={18}/></button>
      </div>
    </header>

    <main className={'relative flex-1 flex flex-col w-full ' + (result ? '' : 'items-center justify-center px-gutter-md py-gutter-lg md:py-gutter-xl')}>
      {!result&&<div className="desk-decoration" aria-hidden="true"><PixelClusterLeft/><PixelPillar/><PixelClusterRight/></div>}

      <div className={'relative z-10 w-full mx-auto flex flex-col ' + (result ? 'review-output px-gutter-md md:px-gutter-lg py-gutter-lg ' + (mode==='interview/questions'?'max-w-3xl':mode==='improve'?'max-w-5xl':'max-w-6xl') : 'max-w-6xl')}>
        {!(result && activeMode) && (<>
        {/* Hero */}
        <section className="text-center max-w-2xl mx-auto mb-gutter-lg animate-fade-up">
          <span className="font-label text-label-sm uppercase text-secondary-text">YOUR CAREER, REFINED.</span>
          <h1 className="font-display text-display-lg-mobile md:text-display-lg text-ink-primary mt-gutter-xs text-balance">What&apos;s your next move?</h1>
          <p className="font-body text-body-lg text-secondary-text mt-gutter-sm text-pretty">Your resume has a story. Let&apos;s make sure the right people notice it.</p>
        </section>

        {/* Review desk container */}
        <section className="relative z-10 w-full max-w-[740px] mx-auto bg-white-panel border-2 border-border-ink rounded-lg offset-shadow p-gutter-md md:p-gutter-lg flex flex-col gap-gutter-md animate-fade-up-delay">
          <input hidden type="file" ref={fileInput} accept=".pdf,.docx,.txt" aria-label="Resume file" onChange={e=>{select(e.target.files[0]);e.target.value=''}}/>

          {/* Dropzone */}
          <div id="upload-area"
            className={'border-2 border-dashed rounded-md p-gutter-lg flex flex-col items-center justify-center text-center gap-gutter-md transition-colors ' + (drag ? 'border-border-ink bg-yellow-container offset-shadow-sm' : 'border-border-ink bg-warm-bg')}
            onDragOver={e=>{e.preventDefault();setDrag(true)}} onDragLeave={()=>setDrag(false)}
            onDrop={e=>{e.preventDefault();setDrag(false);select(e.dataTransfer.files[0])}}>
            {!resume ? (
              <div className="flex flex-col items-center gap-gutter-sm">
                <div className="w-11 h-11 rounded-sm bg-white-panel border border-border-ink flex items-center justify-center"><IconFileUp size={22} aria-hidden="true" /></div>
                <div>
                  <h2 className="font-headline text-headline-md text-ink-primary">Drop your resume here.</h2>
                  <p className="font-body text-body-md text-secondary-text mt-0.5">{user?'Choose a resume to save in your workspace.':'Review a PDF privately in this tab, or try the sample. Sign in to save files.'}</p>
                </div>
                <div className="flex flex-wrap items-center justify-center gap-gutter-sm mt-1">
                  <button type="button" className="px-gutter-md py-2 rounded-sm bg-ink-primary text-white-panel border border-border-ink font-label text-label-sm hover:opacity-90" onClick={()=>fileInput.current.click()}>Browse files</button>
                  <button type="button" className="px-gutter-md py-2 rounded-sm bg-white-panel text-ink-primary border border-border-ink font-label text-label-sm hover:bg-light-grey" disabled={authLoading||!!busy} onClick={useSample}>Use sample resume</button>
                </div>
                <p className="font-label text-label-sm text-secondary-text">PDF · DOCX · TXT · Maximum size 10 MB</p>
              </div>
            ) : (
              <div className="w-full flex flex-col items-center gap-gutter-sm">
                <div className="w-full max-w-lg bg-white-panel border border-border-ink rounded-md offset-shadow-sm p-gutter-md flex flex-wrap items-center justify-between gap-gutter-md">
                  <div className="flex items-center gap-gutter-md min-w-0">
                    <span className="w-10 h-11 shrink-0 rounded-sm bg-orange-accent text-ink-primary border border-border-ink flex items-center justify-center font-mono text-label-sm font-bold">{fileExt.slice(0,4)}</span>
                    <div className="text-left min-w-0">
                      <p className="font-headline text-title-md text-ink-primary truncate">{resume.fileName}</p>
                      <p className="font-label text-label-sm text-secondary-text">v{resume.version} · {text.length.toLocaleString('en-US')} / 12,000 characters</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-gutter-xs shrink-0">
                    <button type="button" onClick={()=>setExtractedOpen(!extractedOpen)} className="px-2.5 py-1.5 rounded-sm bg-light-grey border border-border-ink font-label text-label-sm text-ink-primary hover:bg-yellow-container">{extractedOpen?'Hide text':'Review extracted text'}</button>
                    <button type="button" aria-label="Remove file" onClick={resetDesk} className="w-8 h-8 rounded-sm bg-light-grey border border-border-ink flex items-center justify-center hover:bg-error-container"><X size={16}/></button>
                  </div>
                </div>
                <p className="font-label text-label-sm text-secondary-text">{resume.local?'Private PDF · Text stays in this tab until you choose to save.':resume.sample?'Interactive demo · Example feedback in this tab.':'Drop another file to replace it'}</p>
              </div>
            )}

            {resume?.local&&<button className="desk-action" onClick={saveLocal}>Save text to workspace</button>}
            {!modal && (busy || error) && message}
            {/* 3-step parsing sequence */}
            {parseStep>=0 && (
              <div className="w-full max-w-lg bg-white-panel border-2 border-border-ink rounded-md offset-shadow-sm p-gutter-md flex flex-col gap-gutter-sm text-left" aria-live="polite">
                <div className="flex items-center justify-between">
                  <span className="font-mono text-label-sm uppercase text-ink-primary">Parsing Resume...</span>
                  <span className="font-mono text-label-sm text-on-orange-container">Step {parseStep+1} of 3</span>
                </div>
                <div className="grid grid-cols-3 gap-gutter-xs">
                  {['1. Extract','2. Sections','3. Keywords'].map((s,i)=>(
                    <div key={s} className={'px-2 py-1 rounded-sm border border-border-ink font-mono text-label-sm ' + (i<parseStep?'bg-success-container text-on-success-container border-success':i===parseStep?'bg-yellow-container text-on-yellow-container':'bg-light-grey text-secondary-text')}>
                      {s}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Extracted text editor */}
          {resume && extractedOpen && (
            <div className="border border-border-ink rounded-md bg-warm-bg p-gutter-md flex flex-col gap-gutter-sm animate-slide-in">
              <div className="flex items-center justify-between">
                <span className="font-label text-label-lg text-ink-primary">Extracted Resume Text</span>
                <button type="button" onClick={()=>setExtractedOpen(false)} className="font-label text-label-sm text-secondary-text hover:text-ink-primary">Done</button>
              </div>
              {(resume.truncated||resume.parsedJson?.layout?.truncated) && <p className="font-label text-label-sm text-on-yellow-container bg-yellow-container border border-border-ink rounded-sm px-gutter-sm py-1">Only the first 12,000 characters were extracted. Exports include this excerpt only.</p>}
              {gap&&<p role="status" className="text-body-sm bg-yellow-container p-2">Review the selected passage for {gap}. Mention it only if you actually used it. No text has been inserted.</p>}
              <textarea
                readOnly={!!resume.sample} rows={8} aria-label="Extracted resume text" maxLength={12000}
                className="w-full rounded-sm border border-border-ink bg-white-panel font-mono text-body-sm text-ink-primary p-gutter-sm focus:border-ink-primary"
                value={text} onChange={e=>{edit(e.target.value);setResult(null)}}/>
              <div className="flex flex-wrap items-center justify-between gap-gutter-sm">
                <small className="font-label text-label-sm text-secondary-text">{text.length.toLocaleString('en-US')} / 12,000 characters</small>
                <div className="flex flex-wrap items-center gap-gutter-xs">
                  {resume.sample||resume.local ? null : dirty
                    ? <button className="px-gutter-md py-1.5 rounded-sm bg-ink-primary text-white-panel border border-border-ink font-label text-label-sm disabled:opacity-50" disabled={!text.trim()||!!busy} onClick={()=>run('Saving',save)}>Save corrections</button>
                    : <>
                        {['pdf','docx','txt'].map(f=><button key={f} onClick={()=>download(f)} className="px-2.5 py-1.5 rounded-sm bg-white-panel border border-border-ink font-label text-label-sm text-ink-primary hover:bg-light-grey inline-flex items-center gap-1"><Download size={13}/>{f.toUpperCase()}</button>)}
                        <button onClick={sharing} className="px-2.5 py-1.5 rounded-sm bg-white-panel border border-border-ink font-label text-label-sm text-ink-primary hover:bg-light-grey inline-flex items-center gap-1"><Link2 size={13}/>{share?'Revoke link':'Share'}</button>
                      </>}
                </div>
              </div>
              {share && <label className="font-label text-label-sm text-secondary-text flex flex-col gap-1">Read-only link · expires in 24 hours
                <input readOnly onFocus={e=>e.target.select()} value={window.location.origin+'/share/'+share}
                  className="w-full rounded-sm border border-border-ink bg-white-panel font-mono text-label-sm text-ink-primary p-gutter-sm"/></label>}
              {text.includes('[ADD REAL METRIC]') && <p className="font-label text-label-sm text-on-yellow-container bg-yellow-container border border-border-ink rounded-sm px-gutter-sm py-1">Replace each placeholder with your measured result. Unresolved placeholders appear in exports.</p>}
            </div>
          )}

          {/* JD toggle */}
          <div className="flex flex-col gap-gutter-sm">
            <div className="flex items-center justify-between">
              <button type="button" aria-expanded={jdOpen} onClick={()=>setJdOpen(!jdOpen)} className="inline-flex items-center gap-1.5 font-label text-label-sm text-secondary-text hover:text-ink-primary transition-colors">
                <IconSlidersHorizontal size={16} aria-hidden="true" />
                <span>Tailor to a job description (optional)</span>
              </button>
              {job.trim() && <span className="font-mono text-label-sm text-on-success-container bg-success-container px-2 py-0.5 rounded-sm border border-success">Role attached</span>}
            </div>
            {jdOpen && (
              <div className="border border-border-ink rounded-md bg-warm-bg p-gutter-md flex flex-col gap-gutter-sm animate-slide-in">
                <div className="flex items-center justify-between gap-gutter-sm">
                  <label htmlFor="jd-input" className="font-label text-label-sm uppercase text-ink-primary">Target Role or Job Description</label>
                  <div className="flex items-center gap-gutter-sm">
                    <button type="button" onClick={()=>attach(SAMPLE_JD)} className="font-label text-label-sm text-on-lavender-container underline hover:text-ink-primary">Use sample JD</button>
                    <button type="button" onClick={()=>{attach('')}} className="font-label text-label-sm text-secondary-text hover:text-ink-primary">Clear</button>
                  </div>
                </div>
                <textarea id="jd-input" rows={3} maxLength={6000}
                  placeholder="Paste the target role title or job description to tailor feedback and interview questions..."
                  className="w-full rounded-sm border border-border-ink bg-white-panel font-body text-body-sm text-ink-primary p-gutter-sm focus:border-ink-primary"
                  value={job} onChange={e=>{attach(e.target.value);setResult(null)}}/>
                {job.trim() && ats && (
                  <div className="border border-border-ink rounded-sm bg-white-panel p-gutter-sm flex flex-col gap-gutter-sm">
                    <div className="flex flex-wrap items-center justify-between gap-gutter-xs">
                      <span className="font-label text-label-sm uppercase text-ink-primary">ATS Keyword Match Preview</span>
                      <span className="font-mono text-label-sm text-on-yellow-container bg-yellow-container border border-border-ink rounded-sm px-2 py-0.5">{!ats.total?"No recognized skills":!resume?ats.total+" skills":ats.matchedCount+"/"+ats.total+" matched · "+ats.score+"%"}</span>
                    </div>
                    <div className="w-full h-2 bg-light-grey border border-border-ink rounded-sm overflow-hidden">
                      <div className="h-full bg-success transition-all" style={{width:(ats.score||0)+'%'}}/>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {ats.matched.map(t=><span key={'m'+t} className="font-mono text-label-sm px-2 py-0.5 rounded-sm border border-success bg-success-container text-on-success-container">✓ {t}</span>)}
                      {ats.missing.map(t=><button disabled={!resume} onClick={()=>inspectSkill(t)} key={'x'+t} className="font-mono text-label-sm px-2 py-0.5 rounded-sm border border-orange-accent bg-orange-container text-on-orange-container">{resume?"Review ":""}{t}</button>)}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Workflow cards */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-gutter-md items-stretch">
            {modes.map(m=>{
              const selected = mode===m.id;
              return (
                <button type="button" key={m.id} data-workflow={m.id} aria-pressed={selected}
                  disabled={!!busy||resume?.local&&m.id!=='roast'} onClick={()=>selectMode(m.id)}
                  className={'workflow-card disabled:opacity-50 text-left border-2 border-border-ink rounded-md p-gutter-md flex flex-col justify-between gap-gutter-md ' + (selected ? m.selected+' offset-shadow-sm' : 'bg-white-panel')}>
                  <div className="flex flex-col gap-gutter-sm">
                    <div className="flex items-center justify-between">
                      {m.icon && <span className={'w-9 h-9 rounded-sm border border-border-ink flex items-center justify-center '+m.iconBox}>{m.icon}</span>}
                      <span className={'font-label text-label-sm uppercase '+(m.id==='roast'?'text-on-orange-container':m.id==='improve'?'text-on-yellow-container':'text-on-lavender-container')}>{m.tag}</span>
                    </div>
                    <h3 className="font-headline text-title-md text-ink-primary">{m.title}</h3>
                    <p className="font-body text-body-sm text-secondary-text">{m.id==='roast'?'Brutally honest feedback. Find the weaknesses, missing details, and mistakes holding your resume back.':m.id==='improve'?'Sharper bullets, stronger wording, and better structure. Make every word count.':'Practice a mock interview based on your resume and job description.'}</p>
                  </div>
                  <span className="font-label text-label-sm text-ink-primary underline underline-offset-4">{m.cta}</span>
                </button>
              );
            })}
          </div>

          {/* Continue row */}
          <div className="flex items-center justify-between pt-gutter-xs border-t border-light-outline-variant">
            <span className="font-label text-label-sm text-secondary-text">{!mode?'Choose a workflow':!resume?'Choose a file or try the sample':!text.trim()?'Add resume text':activeMode.cta}</span>
            <button type="button" disabled={!canContinue} aria-label="Continue to selected workflow"
              onClick={()=>generate()}
              className={'h-10 px-3 gap-1 rounded-sm border border-border-ink flex items-center justify-center transition-colors ' + (canContinue?'bg-ink-primary text-white-panel offset-shadow-sm hover:opacity-90':'bg-light-grey text-secondary-text opacity-60 cursor-not-allowed')}>
              Continue <ArrowUpRight size={18}/>
            </button>
          </div>
        </section>

        {/* Scattered micro-glyphs footer */}
        <div className="hidden md:flex items-center gap-gutter-xl mt-gutter-lg font-mono text-label-sm text-secondary-text opacity-40 select-none" aria-hidden="true">
          <span>% : t ;</span><span>[ x ]</span><span>S · o · t</span><span>:: %</span>
        </div>

        </>)}

        {/* Result */}
        {result && activeMode && (<>
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            {mode!=='roast' && <button onClick={backToDesk} className="font-label underline">← Back to Desk</button>}
            {resume.local && <span className="font-label text-label-sm">Private PDF · Rule-based review in this tab</span>}
            {result.provider==="local"&&<span>Verified wording rules</span>}
            {resume.sample && <span className="font-label text-label-sm">Sample walkthrough · Illustrative feedback only</span>}
          </div>
          <section ref={output} className="flex flex-col md:flex-row md:items-end justify-between gap-gutter-md border-b-2 border-border-ink pb-gutter-lg animate-fade-up">
            <div>
              <span className={'font-label text-label-sm uppercase px-2 py-0.5 rounded-sm border ' + (mode==='roast'?'bg-orange-container text-on-orange-container border-orange-accent':mode==='improve'?'bg-yellow-container text-on-yellow-container border-border-ink':'bg-lavender-container text-on-lavender-container border-lavender-accent')}>{activeMode.meta[0]}</span>
              <h1 className="font-display text-display-md-mobile md:text-display-md text-ink-primary mt-gutter-sm">{activeMode.meta[1]}</h1>
              <p className="font-body text-body-lg text-secondary-text mt-1 max-w-prose">{activeMode.meta[2]}</p>
            </div>
            {mode==='interview/questions' ? (
              <div className="flex flex-col gap-1 shrink-0">
                <span className="font-label text-label-sm uppercase text-secondary-text">Interviewer Persona</span>
                <div role="group" aria-label="Interviewer persona" className="inline-flex flex-wrap gap-1 bg-white-panel border-2 border-border-ink rounded-sm p-1 offset-shadow-sm">
                  {[['staff','Staff Eng'],['manager','Eng Manager'],['recruiter','Recruiter']].map(([k,label])=>(
                    <button key={k} type="button" data-persona={k} aria-pressed={persona===k} disabled={!!busy}
                      onClick={()=>switchPersona(k)}
                      className={'px-2.5 py-1 rounded-sm font-label text-label-sm disabled:opacity-50 ' + (persona===k?'bg-ink-primary text-white-panel':'bg-warm-bg text-ink-primary hover:bg-lavender-container')}>
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            ) : mode==='roast' ? (
              <div className="flex flex-wrap items-center gap-gutter-sm shrink-0">
                <span className="px-gutter-sm py-1.5 rounded-sm bg-white-panel border border-border-ink font-label text-label-sm text-ink-primary">{resume.fileName}</span>
                <button type="button" onClick={backToDesk} className="inline-flex items-center gap-1 px-gutter-md py-1.5 rounded-sm bg-white-panel border border-border-ink offset-shadow-sm font-label text-label-sm text-ink-primary hover:bg-light-grey"><IconArrowLeft size={16} aria-hidden="true" />Back to Desk</button>
              </div>
            ) : (
              <span className="px-gutter-sm py-1.5 rounded-sm bg-white-panel border border-border-ink font-label text-label-sm text-ink-primary self-start md:self-auto">{resume.fileName} · v{resume.version}</span>
            )}
          </section>
          {!modal && (busy || error) && message}
          <div className="mt-gutter-lg flex flex-col gap-gutter-lg animate-fade-up">
            {result.items && <Review items={result.items} source={resume.rawText} onFixImprove={resume.local?null:(quote,i)=>generate('improve',persona,quote,i)}/>}
            {result.suggestions && <Improve key={generation} savedWork={work.current} onWork={remember} focus={focus} busy={!!busy} regenerate={()=>generate('improve',persona,focus,-1,true)} suggestions={result.suggestions} resume={resume} text={text} apply={resume.sample ? undefined : edits=>run('Saving revision',async()=>{
              open((await api.post('/resumes/'+resume.id+'/improve/apply',{edits})).data);
            },true)}/>}
            {result.questions && <Interview key={generation} savedWork={work.current} onWork={remember} restart={()=>{remember(null);bump(n=>n+1)}} questions={result.questions} feedback={resume.sample ? (answer,done)=>done(sampleFeedback(answer.answer)) : (answer,done)=>run('Reviewing answer',async()=>{
              done((await api.post('/resumes/'+resume.id+'/interview/feedback',{...answer,jobDescription:job},options)).data);
            })}/>}
          </div>
        </>)}
      </div>
    </main>

    {/* Mobile bottom nav */}
    <nav aria-label="Mobile navigation" className="md:hidden fixed bottom-0 inset-x-0 z-30 bg-white-panel border-t-2 border-border-ink h-16 px-gutter-lg flex items-center justify-around">
      <Link href="/" onClick={e=>{e.preventDefault();backToDesk();choose('');close()}} aria-current="page" className="flex flex-col items-center gap-0.5 text-ink-primary"><IconHouse size={22} aria-hidden="true" /><span className="font-label text-label-sm">Home</span></Link>
      <Link href="/dashboard" className="flex flex-col items-center gap-0.5 text-secondary-text"><IconFolder size={22} aria-hidden="true" /><span className="font-label text-label-sm">My Resumes</span></Link>
    </nav>

    {/* Dialogs */}
    <dialog style={{margin:"auto"}} ref={dialog} onCancel={close} aria-labelledby="modal-title" className="rounded-lg border-2 border-border-ink bg-white-panel p-0 w-[min(480px,92vw)] offset-shadow backdrop:bg-ink-primary/40">
      <div className="p-gutter-lg flex flex-col gap-gutter-md">
        <div className="flex items-center justify-between border-b-2 border-border-ink pb-gutter-sm">
          <h2 id="modal-title" className="font-headline text-headline-md text-ink-primary">{modal==='Sign in'&&register?'Create free account':modal==='Menu'?'Menu':modal}</h2>
          <button className="w-9 h-9 rounded-sm border border-border-ink bg-light-grey flex items-center justify-center" aria-label="Close" onClick={close}><X size={18}/></button>
        </div>
        {modal==='Menu' && <div className="flex flex-col gap-gutter-sm">
          {navLinks}
          <button type="button" onClick={()=>{show('');openModal('How it works')}} className="text-left px-gutter-sm py-1.5 rounded-sm font-label text-label-sm text-secondary-text hover:text-ink-primary">How it works</button>
          <button type="button" onClick={()=>{show('');openModal('Provider settings')}} className="text-left px-gutter-sm py-1.5 rounded-sm font-label text-label-sm text-secondary-text hover:text-ink-primary">Provider settings</button>
          {user && <Link href="/settings" onClick={close} className="px-gutter-sm py-1.5 rounded-sm font-label text-label-sm text-secondary-text hover:text-ink-primary">Account settings</Link>}
        </div>}
        {modal==='Restart interview?'&&<>
          <p>Changing the interviewer will clear your answers and feedback.</p>
          <button className="desk-action" onClick={close}>Keep practicing</button>
          <button className="desk-action" onClick={()=>{close();generate('interview/questions',pendingPersona)}}>Change interviewer</button>
        </>}
        {modal==='Sign in' && <form onSubmit={authenticate} className="flex flex-col gap-gutter-md">
          {pendingFile && <p className="font-body text-body-sm text-secondary-text">Sign in or create a free account to save {pendingFile.name} and its revisions.</p>}
          <label className="flex flex-col gap-1 font-label text-label-sm text-secondary-text">Email
            <input required type="email" name="email" autoComplete="email" className="rounded-sm border-2 border-border-ink bg-warm-bg px-gutter-sm py-2 font-body text-body-md text-ink-primary"/></label>
          <label className="flex flex-col gap-1 font-label text-label-sm text-secondary-text">Password
            <input type="password" name="password" required minLength={8} placeholder="At least 8 characters" autoComplete={register?'new-password':'current-password'} className="rounded-sm border-2 border-border-ink bg-warm-bg px-gutter-sm py-2 font-body text-body-md text-ink-primary"/></label>
          {register&&<label className="text-body-sm"><input required type="checkbox"/> I agree to the <Link href="/terms" className="underline" target="_blank">Terms</Link> and <Link href="/privacy" className="underline" target="_blank">Privacy policy</Link>.</label>}
          <button className="px-gutter-md py-2.5 rounded-sm bg-ink-primary text-white-panel border border-border-ink font-label text-label-sm hover:opacity-90 disabled:opacity-50" disabled={!!busy}>{register?'Create account':'Sign in'}</button>
          <button type="button" className="font-label text-label-sm text-secondary-text underline" onClick={()=>{setRegister(!register);fail('')}}>{register?'Already registered? Sign in':'Create free account'}</button>
          {!pendingFile&&!register&&<AccountOptions/>}
        </form>}
        {modal==='Quick switch' && (()=>{
          const q = quickQuery.trim().toLowerCase();
          const actions = [
            {n:'01',label:'Home / Review Desk',run:()=>{close();backToDesk();choose('')}},
            {n:'02', label:'Roast My Resume', hint:'Brutally honest feedback', run:()=>{close(); if(resume){generate('roast');} else selectMode('roast');}},
            {n:'03', label:'Improve My Resume', hint:'Sharper bullets & wording', run:()=>{close(); if(resume){generate('improve');} else selectMode('improve');}},
            {n:'04', label:'AI Interview', hint:'Mock interview practice', run:()=>{close(); if(resume){setJdOpen(true);generate('interview/questions');} else selectMode('interview/questions');}},
            {n:'05', label:'My Resumes', hint:'Saved versions', run:()=>{close();router.push('/dashboard');}},
            {n:'06', label:'Account Settings', hint:user?'Manage data & privacy':'Sign in first', run:()=>{close();router.push(user?'/settings':'/auth');}},
          ].filter(a=>!q || a.label.toLowerCase().includes(q) || a.n.includes(q));
          return (
            <div className="flex flex-col gap-gutter-sm">
              <div className="flex items-center justify-between border-b border-border-ink pb-gutter-xs">
                <span className="font-mono text-label-sm uppercase text-ink-primary">Quick Switcher</span>
                <button type="button" onClick={close} className="px-1.5 py-0.5 rounded-sm bg-light-grey border border-border-ink font-mono text-label-sm text-ink-primary">ESC</button>
              </div>
              <input type="search" aria-label="Search commands" placeholder="Search commands…" className="p-2 border-2 rounded-sm" value={quickQuery}
                onChange={e=>setQuickQuery(e.target.value)}
                onKeyDown={e=>{
                  if(e.key==='Enter') actions[0]?.run();
                  if(e.key==='ArrowDown'){e.preventDefault();e.currentTarget.nextElementSibling?.querySelector('button')?.focus()}
                }}/>
              {!actions.length&&<p>No matching commands</p>}
              <nav onKeyDown={e=>{
                if(!['ArrowUp','ArrowDown'].includes(e.key))return;
                e.preventDefault();
                const next=e.key==='ArrowDown'?e.target.nextElementSibling:e.target.previousElementSibling;
                (next||e.currentTarget.previousElementSibling).focus();
              }} aria-label="Quick switcher links"  className="flex flex-col gap-1 max-h-64 overflow-y-auto">
                {actions.map(a=>(
                  <button key={a.n} type="button" onClick={a.run}
                    className="w-full flex items-center justify-between px-gutter-sm py-2 rounded-sm hover:bg-lavender-container border border-transparent hover:border-border-ink font-label text-label-sm text-ink-primary text-left">
                    <span>{a.n} — {a.label}</span><span className="font-mono text-secondary-text">→</span>
                  </button>
                ))}
              </nav>
            </div>
          );
        })()}
        {modal==='Account' && <div className="flex flex-col gap-gutter-md">
          <p className="font-body text-body-md text-ink-primary">{user?.email}</p>
          <Link href="/settings" onClick={close} className="font-label text-label-sm text-ink-primary underline">Account settings</Link>
          <button onClick={()=>run('Signing out',async()=>{await logout();setKey('');resetDesk();close()})} className="text-left font-label text-label-sm text-on-error-container">Sign out</button>
        </div>}
        {modal==='Provider settings' && <form onSubmit={e=>{e.preventDefault();setKey(new FormData(e.currentTarget).get('key').trim());close()}} className="flex flex-col gap-gutter-md">
          {providers?.map(p=><p key={p.provider} className="font-mono text-label-sm text-ink-primary">{providerNames[p.provider]||p.provider} · {p.model} · {p.status}</p>)}
          <p className="font-body text-body-sm text-secondary-text">Status reflects configuration and recent requests. A free key may still hit its quota.</p>
          <label className="flex flex-col gap-1 font-label text-label-sm text-secondary-text">Personal Groq free key
            <input type="password" name="key" autoComplete="off" defaultValue={key} className="rounded-sm border-2 border-border-ink bg-warm-bg px-gutter-sm py-2 font-body text-body-md text-ink-primary"/></label>
          <p className="font-body text-body-sm text-secondary-text">Used only for this tab until reload. Leave blank to use server providers.</p>
          <button className="px-gutter-md py-2.5 rounded-sm bg-ink-primary text-white-panel border border-border-ink font-label text-label-sm hover:opacity-90">Apply settings</button>
        </form>}
        {modal==='How it works' && <div className="flex flex-col gap-gutter-md">
          <p className="font-body text-body-sm text-ink-primary">Choose a file and sign in to save it. Review the extracted text, then choose what to send to {providerName}.</p>
          <p className="font-body text-body-sm text-ink-primary">Follow numbered quotes to check each critique. Accept individual edits and download the saved revision, or practice answering interview questions.</p>
          <p className="font-body text-body-sm text-ink-primary">PDF and Word exports use the extracted text layout. Check columns, fonts and page breaks before applying.</p>
          <Link href="/privacy" onClick={close} className="font-label text-label-sm text-ink-primary underline">Read the privacy details</Link>
        </div>}
        {modal && message}
      </div>
    </dialog>
  </div>;
}
