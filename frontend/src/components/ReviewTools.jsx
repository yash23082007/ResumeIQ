'use client';

import {ArrowRight as IconArrowRight, Eye as IconEye, FileText as IconFileText, Terminal as IconTerminal, Timer as IconTimer} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, X } from 'lucide-react';
import {diagnostics,layoutIssues} from '@/services/review.mjs';
import {exportScores} from '@/services/downloads';
import DraftExport from './DraftExport';
import {getApiErrorMessage} from '@/services/api';

const SEV = {
  critical: {chip:'bg-error-container text-on-error-container border-error', bar:'bg-error', quote:'border-error', count:'bg-error-container text-on-error-container'},
  high:     {chip:'bg-orange-container text-on-orange-container border-orange-accent', bar:'bg-orange-accent', quote:'border-orange-accent', count:'bg-orange-container text-on-orange-container'},
  medium:   {chip:'bg-yellow-container text-on-yellow-container border-border-ink', bar:'bg-yellow-accent', quote:'border-yellow-accent', count:'bg-yellow-container text-on-yellow-container'},
  low:      {chip:'bg-light-grey text-ink-primary border-border-ink', bar:'bg-light-grey', quote:'border-light-outline-variant', count:'bg-light-grey text-ink-primary'},
};
const ORDER = ['critical','high','medium','low'];

function sevCounts(items){
  const c = {all:items.length};
  for(const s of ORDER) c[s]=items.filter(x=>x.severity===s).length;
  return c;
}

// Split resume text into ATS-style reading blocks: contact/header first,
// then each detected section heading followed by its lines.
function atsBlocks(source){
  const lines = source.split('\n');
  const blocks = [];
  let cur = {label:'Contact', lines:[]};
  const push = ()=>{ if(cur.heading||cur.lines.join('').trim()) blocks.push(cur); };
  for(const raw of lines){
    const line = raw.trim();
    const isHead = line.length>2 && line.length<48 && /^[A-Z][A-Z0-9 &/·—–\-]+$/.test(line) && /[A-Z]{3}/.test(line);
    if(isHead&&/SUMMARY|PROFILE|OBJECTIVE|EXPERIENCE|EMPLOYMENT|WORK HISTORY|POSITIONS|EDUCATION|ACADEMIC|SKILLS|TOOLS|TECHNOLOGIES|PROJECT|CERTIF|AWARD|HONOR|PUBLICATION|LANGUAGES|INTERESTS/.test(line)){
      push();
      const up = line.toUpperCase();
      const label = /SUMM|PROFILE|OBJECTIVE/.test(up) ? 'Summary'
        : /EXPERIENCE|EMPLOYMENT|WORK HISTORY|POSITIONS/.test(up) ? 'Experience'
        : /EDUCATION|ACADEMIC/.test(up) ? 'Education'
        : /SKILL|TOOL|TECH/.test(up) ? 'Skills'
        : /PROJECT/.test(up) ? 'Projects'
        : /CERTIF|AWARD|HONOR|PUBLICATION/.test(up) ? 'Credentials'
        : line;
      cur = {label, heading:raw, lines:[]};
    } else {
      cur.lines.push(raw);
    }
  }
  push();
  return blocks;
}

// Ordered evidence spans for scan mode: every verbatim quote flagged once,
// in document order, with everything else dimmed.
function evidenceSpans(source, items){
  const spans = [];
  items.forEach((x,i)=>{
    const q = x?.resume_quote;
    if(!q) return;
    const start = source.indexOf(q);
    if(start>=0) spans.push({start,end:start+q.length,ord:i+1});
  });
  spans.sort((a,b)=>a.start-b.start);
  const kept = [];
  let cursor = 0;
  for(const s of spans){
    if(s.start<cursor) continue; // skip overlapping dupes
    kept.push(s); cursor = s.end;
  }
  return kept;
}

// Renders resume text as the mockup's structured document: contact header,
// then labelled sections with sub-heading lines and bullet items. `mark`
// optionally highlights matching lines (verbatim evidence / accepted edits).
function ResumeDoc({text, mark}){
  const blocks = atsBlocks(text);
  if(!blocks.length) return <pre className="whitespace-pre-wrap font-body text-body-sm leading-relaxed m-0">{text}</pre>;
  const first = blocks[0];
  const nameLine = first.label!=='Contact' ? first.label
    : (first.lines.find(l=>l&&!/@/.test(l)&&l.length<48)||'');
  const isHeader = !!nameLine && (first.label!=='Contact' || first.lines.length>1);
  const header = isHeader ? {name:nameLine, contact:(first.label!=='Contact'?first.lines:first.lines.filter(l=>l!==nameLine)).filter(l=>l)} : null;
  const rest = isHeader ? blocks.slice(1) : blocks;
  const hit = t => mark && mark(t);
  return (
    <div className="flex flex-col gap-gutter-md font-body text-body-sm text-ink-primary">
      {header && (
        <div className="border-b border-light-outline-variant pb-gutter-sm flex items-start justify-between gap-gutter-sm">
          <div>
            <p className="font-headline text-title-md">{header.name}</p>
            <p className="font-mono text-label-sm text-secondary-text">{header.contact.join(' · ')}</p>
          </div>
        </div>
      )}
      {rest.map((b,i)=>(
        <div key={i}>
          <p className="font-label text-label-sm uppercase text-secondary-text mb-1">{b.label}</p>
          <div className="flex flex-col gap-1">
            {b.lines.filter(l=>l).map((l,i)=>{
              const t = l.replace(/^[•\-*▪◦·–—]+\s*/,'');
              const sub = /[—–(]/.test(t) || (/^[A-Z][^.!?]{2,60}$/.test(t) && t.length<60);
              const node = hit(t) ? <mark className="scan-passage">{t}</mark> : t;
              return sub
                ? <p key={i} className="font-semibold">{node}</p>
                : <p key={i} className="flex gap-1.5"><span aria-hidden="true">•</span><span className="flex-1">{node}</span></p>;
            })}
          </div>
        </div>
      ))}
    </div>
  );
}

function byCategory(items){
  const cats = Object.create(null);
  for(const x of items){
    const name = (x.category||'General').trim() || 'General';
    (cats[name] ||= {name, counts:{critical:0,high:0,medium:0,low:0}}).counts[x.severity] = (cats[name].counts[x.severity]||0)+1;
  }
  return Object.values(cats).sort((a,b)=>ORDER.reduce((n,s)=>n+b.counts[s],0)-ORDER.reduce((n,s)=>n+a.counts[s],0));
}

// Both workflows use the same text-based diagnostics.
const AXES = [
  {key:'metrics', label:'METRICS',  match:/keyword|relevance|role|jd|domain|missing skill|target|scale|scope/i},
  {key:'ats',      label:'ATS',     match:/ats|pars|applicant|layout|section order|header|contact info|machine/i},
  {key:'clarity',  label:'CLARITY', match:/clarity|readab|generic|wordy|style|grammar|clich|jargon|passion|summary/i},
  {key:'impact',   label:'IMPACT',  match:/impact|quantif|metric|bullet|verb|achievement|result|claim|passive|ownership|unsubstantiated|responsibilit/i},
  {key:'ownership', label:'OWN',     match:/format|consisten|length|verbose|verbosity|detail|structure|education|skill|redundan|section|owner/i},
];

// Mockup pentagon geometry (viewBox 160×140, center 80,70) — fixed points,
// data vertices interpolate from center toward each outer vertex by score.
const CX=80, CY=70;
const OUTER = [[80,14],[142,58],[118,126],[42,126],[18,58]];
const INNER = [[80,41],[111,63],[99,97],[61,97],[49,63]];
const SPokes = OUTER.map(([x,y])=><line key={x+'-'+y} x1={CX} y1={CY} x2={x} y2={y} stroke="#D4D4D0" strokeWidth="1"/>);
const OUTER_PTS = OUTER.map(p=>p.join(',')).join(' ');
const INNER_PTS = INNER.map(p=>p.join(',')).join(' ');
const LABEL_POS = [[80,5,'middle'],[151,59,'start'],[122,143,'middle'],[38,143,'middle'],[9,59,'end']];
const lerp = (o,v)=>[CX+(o[0]-CX)*v/100, CY+(o[1]-CY)*v/100];

function AxisRadar({axes, items=[], active, onSelect, compact=false}){
  const [display,setDisplay]=useState(axes);
  const current=useRef(axes);
  useEffect(()=>{
    const from=current.current;
    if(Object.keys(axes).every(k=>from[k]===axes[k])) return;
    const start=performance.now();
    let frame;
    function draw(now){
      const t=window.matchMedia('(prefers-reduced-motion: reduce)').matches?1:Math.min(1,(now-start)/450);
      current.current=t===1?axes:Object.fromEntries(Object.entries(axes).map(([k,v])=>[k,from[k]+(v-from[k])*t]));
      setDisplay(current.current);
      if(t<1) frame=requestAnimationFrame(draw);
    }
    frame=requestAnimationFrame(draw);
    return ()=>cancelAnimationFrame(frame);
  },[axes]);
  const vals = AXES.map(a=>display[a.key]);
  const scored = vals.filter(v=>typeof v==='number');
  const mean = scored.length ? Math.round(scored.reduce((a,b)=>a+b,0)/scored.length) : null;
  // Unmeasured axes plot at the mean so the pentagon keeps its shape.
  const plotVal = i => typeof vals[i]==='number' ? Math.max(0,Math.min(100,vals[i])) : (mean ?? 0);
  const dataPts = OUTER.map((o,i)=>lerp(o,plotVal(i)).map(n=>n.toFixed(1)).join(',')).join(' ');
  return (
    <div className={compact?'w-20 md:w-32 shrink-0':'bg-warm-bg border border-border-ink rounded-sm p-gutter-sm flex flex-col items-center gap-1 w-full max-w-[220px]'}>
      <svg viewBox="-30 -16 220 175" className="w-full" role="img"
        aria-label={'Five-axis diagnostic'+(mean!=null?' — composite '+mean:'')}>
        <polygon points={OUTER_PTS} fill="#FFFFFF" stroke="#181818" strokeWidth="1.5"/>
        <polygon points={INNER_PTS} fill="none" stroke="#D4D4D0" strokeWidth="1"/>
        {SPokes}
        <polygon points={dataPts} fill="#F15A38" fillOpacity="0.28" stroke="#F15A38" strokeWidth="2"/>
        {AXES.map((a,i)=>{
          const [x,y]=lerp(OUTER[i],plotVal(i));
          const na = typeof vals[i] !== 'number';
          const isActive = active===a.key;
          return (
            <g key={a.key} role={onSelect?"button":undefined} tabIndex={onSelect?0:undefined} aria-label={(onSelect?"Filter findings by ":"")+a.label+(na?' (not measured)':' '+Math.round(vals[i]))}
              aria-pressed={isActive} className={onSelect?"cursor-pointer":""}
              onClick={()=>!na && onSelect?.(isActive?'all':a.key)}
              onKeyDown={e=>{if((e.key==='Enter'||e.key===' ')){e.preventDefault();!na&&onSelect?.(isActive?'all':a.key)}}}>
              <circle cx={x} cy={y} r={isActive?5:3} fill={na?'#D4D4D0':plotVal(i)>=70?'#181818':'#F15A38'} stroke={isActive?'#F15A38':'none'} strokeWidth="2"/>
              <text className={compact?"hidden md:block":""} x={LABEL_POS[i][0]} y={LABEL_POS[i][1]} textAnchor={LABEL_POS[i][2]}
                fontFamily="IBM Plex Mono, monospace" fontSize="11" fontWeight="700"
                fill={na?'#A3A3A0':(isActive||plotVal(i)<70)?'#8E251A':'#111111'}>{a.label}</text>
            </g>
          );
        })}
      </svg>
      {!!items.length&&<div className="flex flex-wrap items-center justify-center gap-1 pt-1" role="group" aria-label="Filter findings by radar axis">
        {AXES.map((a,i)=>{
          const v = vals[i];
          const list = a.match ? items.filter(x=>a.match.test(x.category||'')) : [];
          if(!list.length) return null;
          const worst = ORDER.find(s=>list.some(x=>x.severity===s)) || 'low';
          const isActive = active===a.key;
          const sevChip = {
            critical:'bg-error-container border-error text-on-error-container',
            high:'bg-orange-container border-orange-accent text-on-orange-container',
            medium:'bg-yellow-container border-border-ink text-on-yellow-container',
            low:'bg-light-grey border-border-ink text-ink-primary',
          }[worst];
          return (
            <button key={a.key} type="button" aria-pressed={isActive}
              onClick={()=>onSelect(isActive?'all':a.key)}
              className={'px-1.5 py-0.5 rounded-sm border font-mono text-label-sm hover:opacity-85 ' + sevChip + (isActive?' outline-2 outline-ink-primary outline-offset-1':'')}>
              {a.label}
            </button>
          );
        })}
      </div>}
    </div>
  );
}

export function Review({items:rawItems, source, onFixImprove}) {
  const items=[...rawItems].sort((a,b)=>ORDER.indexOf(a.severity)-ORDER.indexOf(b.severity));
  const axes=useMemo(()=>diagnostics(source),[source]);
  const issues=layoutIssues(source);
  const [category,setCategory]=useState('');
  const [filter, setFilter] = useState('all');
  const [axis, setAxis] = useState('all');
  const [selected, setSelected] = useState(0);
  const [view, setView] = useState('verbatim'); // verbatim | scan | ats
  const paper = useRef(null);
  const counts = sevCounts(items);
  const axisRe = axis==='all' ? null : AXES.find(a=>a.key===axis)?.match;
  const axisItems = axisRe ? items.filter(x=>axisRe.test(x.category||'')) : items;
  const shown = axisItems.map((x,i)=>({x,i:items.indexOf(x)})).filter(({x})=>(!category||(x.category||'General').trim()===category)&&(filter==='all'||x.severity===filter));
  const sevTotal = ORDER.reduce((n,s)=>n+counts[s],0);
  const urgent = counts.critical+counts.high;
  const urgentPct = Math.round(urgent/(sevTotal||1)*100);
  const cats = byCategory(items);
  const evidence = items[selected]?.resume_quote;
  const spans = evidenceSpans(source, items);
  const blocks = view==='ats' ? atsBlocks(source) : null;

  // Scan mode mirrors the mockup: full resume stays readable, the selected
  // finding's passage gets the orange fixation box, other evidence dims.
  function scanNodes(){
    const out = [];
    let cursor = 0;
    spans.forEach((s,si)=>{
      if(s.start>cursor) out.push(<span key={'d'+si}>{source.slice(cursor,s.start)}</span>);
      const isSel = s.ord-1===selected;
      out.push(
        <span key={'m'+si}>
          <span className="scan-badge" aria-hidden="true">{String(s.ord).padStart(2,'0')}</span>
          {isSel
            ? <mark className="scan-passage passage-pulse">{source.slice(s.start,s.end)}</mark>
            : <span className="opacity-45 transition-opacity duration-150">{source.slice(s.start,s.end)}</span>}
        </span>
      );
      cursor = s.end;
    });
    if(cursor<source.length) out.push(<span key="dend">{source.slice(cursor)}</span>);
    return out;
  }

  function jump(i){
    setSelected(i);
    requestAnimationFrame(()=>{
      const mark = paper.current?.querySelector('.scan-passage, mark');
      mark?.focus({preventScroll:true});
      mark?.scrollIntoView({block:'center',behavior:'smooth'});
    });
  }

  return <div className="flex flex-col gap-gutter-lg">
    {/* Assessment overview */}
    <section className="bg-white-panel border-2 border-border-ink rounded-md offset-shadow p-gutter-lg flex flex-col gap-gutter-md">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-gutter-lg items-center">
        <div className="lg:col-span-5 flex flex-col gap-gutter-sm">
          <div className="flex items-center gap-gutter-xs flex-wrap">
            <span className="font-label text-label-sm uppercase text-secondary-text">Overall Assessment</span>
            {(()=>{const vals=AXES.map(a=>axes?.[a.key]).filter(v=>typeof v==='number');
              return vals.length?<span className="px-1.5 py-0.5 rounded-sm bg-yellow-container border border-border-ink font-mono text-label-sm text-on-yellow-container">5-AXIS SCORE: {Math.round(vals.reduce((a,b)=>a+b,0)/vals.length)}</span>:null;})()}
            {axis!=='all' && <button type="button" onClick={()=>setAxis('all')} className="px-1.5 py-0.5 rounded-sm bg-orange-container border border-orange-accent font-mono text-label-sm text-on-orange-container">AXIS: {AXES.find(a=>a.key===axis)?.label} ✕</button>}
          </div>
          <p className="font-body text-body-lg text-ink-primary text-pretty">
            {axis!=='all'
              ? `${axisItems.length} finding${axisItems.length===1?'':'s'} mapped to the ${AXES.find(a=>a.key===axis)?.label} axis — click the axis again or clear the chip to see all.`
              : `${sevTotal} verified critique${sevTotal===1?'':'s'} anchored to your exact wording, ranked by severity.`}
          </p>
        </div>
        <div className="lg:col-span-3 flex items-center justify-center">
          <AxisRadar axes={axes} items={items} active={axis} onSelect={next=>{setCategory('');setAxis(next);setFilter('all')}}/>
        </div>
        <div className="lg:col-span-4 grid grid-cols-2 gap-gutter-sm">
          {ORDER.map(s=>(
            <button key={s} type="button" onClick={()=>setFilter(filter===s?'all':s)}
              className={'border border-border-ink rounded-sm p-gutter-sm text-left ' + SEV[s].count}>
              <span className="font-label text-label-sm uppercase block">{s[0].toUpperCase()+s.slice(1)}</span>
              <span className="font-headline text-headline-lg tabular-nums block">{counts[s]}</span>
            </button>
          ))}
        </div>
      </div>
      <div className="border-t border-light-outline-variant pt-gutter-md flex flex-col gap-gutter-sm">
        <div className="flex flex-wrap items-center justify-between gap-gutter-sm">
          <span className="font-label text-label-sm uppercase text-secondary-text">Finding Density by Severity ({sevTotal} Total)</span>
          <span className="font-mono text-label-sm text-ink-primary tabular-nums">{urgentPct}% High/Critical</span>
        </div>
        <div className="w-full h-5 rounded-sm border-2 border-border-ink bg-warm-bg overflow-hidden flex" role="group" aria-label="Filter by severity">
          {ORDER.map((s,idx)=>counts[s]>0 && (
            <button key={s} type="button" onClick={()=>setFilter(filter===s?'all':s)}
              className={'sev-bar-btn bar-grow h-full border-r border-border-ink last:border-r-0 hover:opacity-85 cursor-pointer ' + SEV[s].bar}
              style={{width:(counts[s]/sevTotal*100)+'%', animationDelay:(idx*0.06)+'s'}}
              title={'Filter '+s+' ('+counts[s]+')'} aria-label={'Filter '+s+' ('+counts[s]+')'}/>
          ))}
        </div>
        {cats.length>0 && (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-gutter-sm pt-1">
            {cats.map(c=>{
              const top = ORDER.find(s=>c.counts[s]>0);
              const parts = ORDER.filter(s=>c.counts[s]>0).map(s=>c.counts[s]+' '+s[0].toUpperCase()+s.slice(1));
              return (
                <button key={c.name} type="button" aria-pressed={category===c.name} onClick={()=>{setCategory(category===c.name?'':c.name);setFilter('all');setAxis('all')}}
                  className="flex items-center justify-between px-gutter-sm py-1.5 rounded-sm bg-warm-bg border border-border-ink text-left">
                  <span className="font-label text-label-sm text-ink-primary text-left">{category===c.name?'✓ ':''}{c.name}</span>
                  <span className={'font-mono text-label-sm tabular-nums '+(SEV[top]?.count||'')}>{parts.join(' · ')}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </section>

    {/* Filter tabs */}
    <div role="tablist" aria-label="Filter findings by severity" className="flex flex-wrap gap-gutter-sm">
      {['all',...ORDER].map(level=>{
        const n = level==='all'?(axis!=='all'?axisItems.length:items.length):counts[level];
        const active = filter===level;
        return (
          <button key={level} type="button" role="tab" aria-selected={active} onClick={()=>{setCategory('');setFilter(level)}}
            className={'px-gutter-md py-2 rounded-sm border border-border-ink font-label text-label-sm transition-colors ' + (active?'bg-ink-primary text-white-panel':'bg-white-panel text-ink-primary '+(level==='critical'?'hover:bg-error-container':level==='high'?'hover:bg-orange-container':level==='medium'?'hover:bg-yellow-container':'hover:bg-light-grey'))}>
            {level==='all'?'All Findings':level[0].toUpperCase()+level.slice(1)} ({n})
          </button>
        );
      })}
    </div>

    <div className="flex flex-wrap gap-2 items-center">
      <button className="desk-action" aria-pressed={view==='compare'} onClick={()=>setView(view==='compare'?'verbatim':'compare')}>
        {view==='compare'?'Close comparison':'Human vs. ATS'}
      </button>
      <span className="font-label text-label-sm">Heuristic scores based on wording, evidence and structure</span>
    </div>
    {view==='compare' && <section className="grid md:grid-cols-2 gap-4">
      <div className="bg-white-panel p-4 border-2 rounded-md min-w-0">
        <h2 className="font-headline text-headline-md mb-3">6-Sec Scan · {spans.length} evidence zones</h2>
        <pre className="font-body text-body-sm">{scanNodes()}</pre>
      </div>
      <div className="bg-white-panel p-4 border-2 rounded-md min-w-0">
        <h2 className="font-headline text-headline-md mb-3">ATS · Extracted text</h2>
        {issues.map(issue=><p key={issue} className="bg-error-container text-on-error-container p-2 mb-2">{issue}</p>)}
        <pre className="font-mono text-body-sm">{source}</pre>
      </div>
    </section>}
    {/* Findings + resume preview */}
    <section className={view==='compare'?'hidden':"grid grid-cols-1 lg:grid-cols-12 gap-gutter-lg items-start"}>
      <div className="lg:col-span-7 flex flex-col gap-gutter-md">
        {!shown.length && <p className="bg-warm-bg border border-border-ink rounded-sm p-gutter-md font-body text-body-sm text-secondary-text">No verified critiques for this filter.</p>}
        {shown.map(({x,i},idx)=>{
          const sev = SEV[x.severity]||SEV.low;
          return (
            <article key={i} data-severity={x.severity}
              className={'finding-card bg-white-panel border-2 border-border-ink rounded-md p-gutter-lg flex flex-col gap-gutter-sm cursor-pointer transition-all ' + (idx===0?'offset-shadow-sm':'hover:offset-shadow-sm')}>
              <div className="flex items-center justify-between gap-gutter-sm">
                <h2 className="font-headline text-title-md text-ink-primary">{x.title}</h2>
                <span className={'px-2 py-0.5 rounded-sm border font-label text-label-sm uppercase shrink-0 '+sev.chip}>{x.severity}</span>
              </div>
              <blockquote className={'bg-warm-bg border-l-4 px-gutter-md py-gutter-sm font-mono text-body-sm text-ink-primary '+sev.quote}>
                &ldquo;{x.resume_quote}&rdquo;
              </blockquote>
              <p className="font-body text-body-md text-secondary-text">{x.critique}</p>
              <div className="bg-orange-container border border-orange-accent rounded-sm p-gutter-sm">
                <span className="font-label text-label-sm uppercase text-on-orange-container block">Suggested Direction</span>
                <p className="font-body text-body-sm text-ink-primary mt-0.5">{x.suggested_fix}</p>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-gutter-sm">
                {onFixImprove
                  ? <button type="button" onClick={()=>onFixImprove(x.resume_quote,i)} className="font-label text-label-sm text-ink-primary underline hover:text-on-orange-container">Fix in Improve →</button>
                  : <span/>}
                <button type="button" onClick={()=>{setView('scan');jump(i);paper.current?.scrollIntoView({block:'nearest'})}} className="font-label text-label-sm text-on-orange-container underline">Highlight passage in resume →</button>
              </div>
            </article>
          );
        })}
      </div>

      {/* Resume preview: verbatim / evidence scan / ATS parse order */}
      <aside className="lg:col-span-5 bg-white-panel border-2 border-border-ink rounded-md offset-shadow p-gutter-lg lg:sticky lg:top-6">
        <div className="flex flex-wrap items-center justify-between gap-gutter-xs border-b border-light-outline-variant pb-gutter-sm mb-gutter-md">
          <span className="font-label text-label-sm uppercase text-secondary-text">Resume Preview · {view==='verbatim'?'Verbatim':view==='scan'?'Human scan':'ATS'}</span>
          <div className="flex flex-wrap items-center gap-gutter-xs">
            <button type="button" onClick={()=>setView(view==='scan'?'verbatim':'scan')} aria-pressed={view==='scan'}
              className={'inline-flex items-center gap-1 px-2 py-0.5 rounded-sm border font-mono text-label-sm ' + (view==='scan'?'bg-ink-primary text-white-panel border-border-ink':'bg-light-grey border-border-ink text-ink-primary hover:bg-yellow-container')}>
              <IconEye size={14} aria-hidden="true" />
              6-Sec Scan
            </button>
            <button type="button" onClick={()=>setView(view==='ats'?'verbatim':'ats')} aria-pressed={view==='ats'}
              className={'inline-flex items-center gap-1 px-2 py-0.5 rounded-sm border font-mono text-label-sm ' + (view==='ats'?'bg-ink-primary text-white-panel border-border-ink':'bg-light-grey border-border-ink text-ink-primary hover:bg-lavender-container')}>
              <IconTerminal size={14} aria-hidden="true" />
              ATS Parse
            </button>
          </div>
        </div>

        {view==='scan' && (
          <div className="mb-gutter-sm px-gutter-sm py-1.5 rounded-sm bg-ink-primary text-white-panel font-mono text-label-sm flex items-center justify-between">
            <span>EYE-PATH SIMULATION · 6.0s</span>
            <span className="text-yellow-accent">{spans.length} FIXATION ZONE{spans.length===1?'':'S'}</span>
          </div>
        )}

        {view==='ats' ? (
          <div className="mb-gutter-sm border-2 border-border-ink rounded-sm bg-warm-bg p-gutter-sm font-mono text-label-sm text-ink-primary flex flex-col gap-1.5">
            <div className="flex items-center justify-between border-b border-border-ink pb-1">
              <span className="font-bold uppercase">Plain-text ATS parse order</span>
              <span className="px-1.5 py-0.5 rounded-sm bg-lavender-container text-on-lavender-container border border-lavender-accent">{blocks.length} SECTIONS</span>
            </div>
            {blocks.map((b,bi)=>{
              const tagCls = ['text-on-lavender-container','text-on-orange-container','text-on-success-container'][bi%3];
              return (
                <p key={bi}><span className={tagCls+' font-bold'}>[{String(bi+1).padStart(2,'0')} {(b.heading||b.label.toUpperCase())}]</span> <span className="block whitespace-pre-wrap">{b.lines.join('\n')}</span></p>
              );
            })}
          </div>
        ) : view==='scan' ? (
          <div className="flex flex-col gap-gutter-md">
            <p className="font-label text-label-sm uppercase text-secondary-text">
              Evidence passages · {spans.length} flagged · document order
            </p>
            <pre ref={paper} className="whitespace-pre-wrap font-body text-body-sm leading-relaxed m-0">
              {spans.length ? scanNodes() : <span className="scan-dim opacity-50">{source}</span>}
            </pre>
          </div>
        ) : (
          <ResumeDoc text={source} mark={t=>{
            if(!evidence) return false;
            const ev = evidence.replace(/\s+/g,' ').trim();
            const line = t.replace(/\s+/g,' ').trim();
            return line.length>10 && (ev.includes(line) || line.includes(ev) || (line.length>30 && ev.includes(line.slice(0,50))));
          }}/>
        )}
      </aside>
    </section>
  </div>;
}

function SuggestedText({text, metrics, onMetric, cardId}){
  // Render suggested text, replacing each [ADD REAL METRIC] with an input.
  const segments = text.split('[ADD REAL METRIC]');
  const parts = [];
  segments.forEach((seg,si)=>{
    parts.push(<span key={cardId+'-s'+si}>{seg}</span>);
    if(si<segments.length-1){
      parts.push(
        <input key={cardId+'-m'+si} type="text"
          value={metrics[si]||''} onChange={e=>onMetric(si,e.target.value)}
          placeholder="ADD REAL METRIC" aria-label={'Real metric '+(si+1)}
          className="metric-input"/>
      );
    }
  });
  return <>{parts}</>;
}

function substituted(edit, metrics){
  const vals = (metrics||[]).map(v=>(v||'').trim());
  if(!vals.some(Boolean)) return edit.suggested_text;
  const segments = edit.suggested_text.split('[ADD REAL METRIC]');
  let i = 0;
  return segments.map((seg,idx)=> idx===segments.length-1 ? seg : seg + (vals[i++] || '[ADD REAL METRIC]')).join('');
}

function wordCount(s){ return (s||'').trim().split(/\s+/).filter(Boolean).length; }

function starState(edit, metrics){
  const metricCount = edit.suggested_text.split('[ADD REAL METRIC]').length-1;
  const filled = (metrics||[]).filter(v=>(v||'').trim()).length;
  const words = substituted(edit, metrics||[]).trim().split(/\s+/).filter(Boolean).length;
  // S/T/A are structural hints: a substantive rewrite (>8 words) reads as a
  // complete sentence; R completes only when every metric placeholder is filled.
  const substance = words >= 8;
  const rDone = metricCount===0 || filled===metricCount;
  return {metricCount, filled, substance, rDone};
}

export function Improve({suggestions, resume, text, apply, regenerate, focus, busy, savedWork, onWork}) {
  const [work,setWork]=useState(savedWork||{choices:{},metrics:{}});
  const {choices,metrics}=work;
  const [history,setHistory]=useState([]);
  function update(next){
    setHistory(h=>[...h.slice(-49),work]);
    setWork(next);
    onWork(next);
  }
  function set(next){
    update({...work,choices:next});
  }
  const [previewOn,setPreviewOn] = useState(false);
  const [saving,setSaving] = useState(false);
  const [err,setErr] = useState('');
  const match=focus?suggestions.findIndex(s=>s.original_text.includes(focus)||focus.includes(s.original_text)):-1;
  const [focusIdx,setFocusIdx] = useState(Math.max(0,match));
  useEffect(()=>{
    if(match<0) return;
    const frame=requestAnimationFrame(()=>cardRefs.current[match]?.scrollIntoView({block:'center'}));
    return ()=>cancelAnimationFrame(frame);
  },[match]);

  const cardRefs = useRef([]);
  const acceptedIdx = suggestions.map((_,i)=>i).filter(i=>choices[i]==='Accept');
  const reviewed = Object.values(choices).filter(Boolean).length;
  const accCount = acceptedIdx.length, rejCount = reviewed-accCount;

  const draft=String(previewText());
  const baseline=useMemo(()=>diagnostics(text),[text]);
  const signals=useMemo(()=>diagnostics(draft),[draft]);

  // Keyboard review: J/K step between cards, A accept, R reject.
  useEffect(()=>{
    function onKey(e){
      if(e.metaKey||e.ctrlKey||e.altKey) return;
      const t = e.target;
      if(t && (t.tagName==='INPUT'||t.tagName==='TEXTAREA'||t.tagName==='SELECT'||t.isContentEditable)) return;
      if(!suggestions.length||document.querySelector('dialog[open]')) return;
      const k = e.key.toLowerCase();
      if(k==='j'||k==='k'){
        e.preventDefault();
        setFocusIdx(f=>{
          const next = k==='j' ? Math.min(suggestions.length-1,f+1) : Math.max(0,f-1);
          cardRefs.current[next]?.scrollIntoView({block:'nearest',behavior:'smooth'});
          return next;
        });
      } else if(k==='a'||k==='r'){
        e.preventDefault();
        set({...choices,[focusIdx]: k==='a'?'Accept':'Reject'});
      }
    }
    window.addEventListener('keydown',onKey);
    return ()=>window.removeEventListener('keydown',onKey);
  });

  function setMetric(i,mi,v){
    const values=[...cardMetrics(i)];
    values[mi]=v;
    update({...work,metrics:{...metrics,[i]:values}});
  }
  function cardMetrics(i){ return metrics[i]||[]; }

  function buildPayload(){
    return acceptedIdx.map(i=>{
      const s = suggestions[i];
      const filled = cardMetrics(i).filter(v=>v.trim());
      return {
        section:s.section, original_text:s.original_text,
        suggested_text: substituted(s, cardMetrics(i)),
        reason:s.reason, type:s.type, confidence:s.confidence,
        ...(filled.length?{userMetrics:true}:{})
      };
    });
  }

  // Client-side preview of accepted edits applied to the current text.
  function previewText(){
    const edits = acceptedIdx.map(i=>({orig:suggestions[i].original_text, next:substituted(suggestions[i],cardMetrics(i))}));
    let out = text;
    const spans = edits.map(e=>({start:out.indexOf(e.orig), e})).filter(s=>s.start>=0)
      .sort((a,b)=>b.start-a.start);
    for(const {start,e} of spans) out = out.slice(0,start)+e.next+out.slice(start+e.orig.length);
    return out;
  }

  async function saveVersion(){
    if(!acceptedIdx.length||saving) return;
    setSaving(true); setErr('');
    try{ await apply(buildPayload()); }
    catch(e){ setErr(getApiErrorMessage(e)); }
    finally{ setSaving(false); }
  }

  return <div className="flex flex-col gap-gutter-lg">
    {focus&&match<0&&<p className="bg-yellow-container p-3 border rounded-sm">No verified edit matches this passage. Review it manually on the desk. “{focus}”</p>}
    {/* Toolbar */}
    <section id="review-toolbar" className="bg-white-panel border-2 border-border-ink rounded-md offset-shadow-sm p-gutter-md flex flex-wrap items-center justify-between gap-gutter-md">
      <div className="flex flex-wrap items-center gap-gutter-sm">
        <button type="button" disabled={!suggestions.length}
          onClick={()=>set(Object.fromEntries(suggestions.map((_,i)=>[i,'Accept'])))}
          className="px-gutter-md py-2 rounded-sm bg-success-container text-on-success-container border border-success font-label text-label-sm hover:opacity-90 disabled:opacity-50">Accept all</button>
        <button type="button" disabled={!suggestions.length}
          onClick={()=>set(Object.fromEntries(suggestions.map((_,i)=>[i,'Reject'])))}
          className="px-gutter-md py-2 rounded-sm bg-light-grey text-ink-primary border border-border-ink font-label text-label-sm hover:bg-error-container disabled:opacity-50">Reject all</button>
        <button className="desk-action" disabled={!history.length} onClick={()=>{
          const last=history.at(-1);setWork(last);onWork(last);setHistory(history.slice(0,-1));
        }}>Undo</button>
        <button className="desk-action" onClick={()=>update({choices:{},metrics:{}})}>Reset</button>
      </div>
      <div className="flex flex-wrap items-center gap-gutter-sm">
        <button type="button" aria-pressed={previewOn} onClick={()=>setPreviewOn(!previewOn)}
          className="inline-flex items-center gap-1 px-gutter-md py-2 rounded-sm bg-lavender-container text-on-lavender-container border border-lavender-accent font-label text-label-sm hover:opacity-90"><IconFileText size={16} aria-hidden="true" />Live Preview</button>
        {apply && <button type="button" disabled={!acceptedIdx.length||saving} onClick={saveVersion}
          className="px-gutter-md py-2 rounded-sm bg-ink-primary text-white-panel border border-border-ink offset-shadow-sm font-label text-label-sm hover:opacity-90 disabled:opacity-50">{saving?'Saving…':'Save new version'}</button>
        }
        <DraftExport text={draft} version={resume.version} bullets={draft.split('\n').filter(l=>/^\s*[•*-]/.test(l)).join('\n')}/>
        <button className="desk-action" onClick={()=>exportScores('Resume review',baseline.overall+' → '+signals.overall,AXES.map(a=>[a.label,signals[a.key]]))}>Before &amp; after PNG</button>
      </div>
    </section>

    {/* Progress + status + real signal meters */}
    <section className="bg-white-panel border-2 border-border-ink rounded-md offset-shadow-sm p-gutter-md grid grid-cols-1 md:grid-cols-12 gap-gutter-md items-center">
      <div className="md:col-span-5 flex flex-col gap-1.5">
        <div className="flex flex-wrap gap-2 items-center justify-between">
          <span className="font-label text-label-sm uppercase text-secondary-text">Review Progress</span>
          <div className="flex flex-wrap items-center gap-2">
            {signals?.overall!=null && <span className="font-mono text-label-sm px-1.5 py-0.5 rounded-sm bg-yellow-container border border-border-ink text-on-yellow-container tabular-nums">Score {baseline.overall} → {signals.overall}</span>}
            <span className="font-mono text-label-sm text-ink-primary tabular-nums">{suggestions.length?reviewed+' / '+suggestions.length+' reviewed':'No verified edits'}</span>
          </div>
        </div>
        <div className="w-full h-3 rounded-sm border border-border-ink bg-warm-bg overflow-hidden flex">
          <div className="h-full bg-success transition-all" style={{width:(accCount/(suggestions.length||1)*100)+'%'}}/>
          <div className="h-full bg-light-grey transition-all" style={{width:(rejCount/(suggestions.length||1)*100)+'%'}}/>
        </div>
        {err && <p role="alert" className="font-body text-body-sm text-on-error-container bg-error-container border border-error rounded-sm px-gutter-sm py-1 w-fit">{err}</p>}
        {!suggestions.length && <p className="bg-warm-bg border border-border-ink rounded-sm p-gutter-md font-body text-body-sm text-secondary-text">No edits passed the source and number checks. <button disabled={busy} onClick={regenerate} className="desk-action">Regenerate Edits</button></p>}
      </div>
      <div className="md:col-span-7 grid sm:grid-cols-3 gap-gutter-sm">
        {[['Ownership',signals?.ownership,'bg-yellow-accent'],['Metrics',signals?.metrics,'bg-orange-accent'],['Clarity',signals?.clarity,'bg-success']].map(([label,val,bar])=>(
          <div key={label} className="border border-border-ink rounded-sm p-2 bg-warm-bg">
            <div className="flex items-center justify-between">
              <span className="font-label text-label-sm text-secondary-text">{label}</span>
              <span className="font-mono text-label-sm text-ink-primary tabular-nums">{val}%</span>
            </div>
            <small className="font-mono">{val-baseline[label.toLowerCase()]>=0?'+':''}{val-baseline[label.toLowerCase()]} pts</small>
            <div className="w-full h-2 mt-1 rounded-sm border border-border-ink bg-white-panel overflow-hidden">
              <div className={'h-full transition-all duration-300 '+bar} style={{width:(val??0)+'%'}}/>
            </div>
          </div>
        ))}
      </div>
    </section>
    {/* Live preview */}
    {previewOn && (
      <section className="bg-white-panel border-2 border-border-ink rounded-md offset-shadow p-gutter-lg flex flex-col gap-gutter-md animate-slide-in">
        <div className="flex flex-wrap items-center justify-between gap-gutter-sm border-b-2 border-border-ink pb-gutter-sm">
          <div>
            <span className="font-label text-label-sm uppercase text-on-lavender-container bg-lavender-container px-2 py-0.5 rounded-sm border border-lavender-accent">LIVE ASSEMBLED PREVIEW</span>
            <h2 className="font-headline text-title-md text-ink-primary mt-1">{resume.fileName}</h2>
          </div>
          <span className="font-mono text-label-sm text-secondary-text">Updates as you accept or type metrics</span>
        </div>
        <ResumeDoc text={draft} mark={t=>{
          const line = t.replace(/\s+/g,' ').trim();
          if(line.length<10) return false;
          return acceptedIdx.some(i=>{
            const s = substituted(suggestions[i],cardMetrics(i)).replace(/\s+/g,' ').trim();
            return s.length>10 && (line.includes(s.slice(0,60)) || s.includes(line));
          });
        }}/>
      </section>
    )}

    {/* Suggestion cards */}
    <section className="flex flex-col gap-gutter-lg">
      {suggestions.length>0&&<div className="sticky top-2 z-10 flex items-center justify-between px-3 gap-2 bg-white-panel border-2 rounded-md offset-shadow-sm">
        <div className="flex items-center gap-2">
          <AxisRadar axes={signals} compact/>
          <div className="font-label text-label-sm" aria-live="polite">
            <span className="block text-secondary-text">Draft score</span>
            <span className="font-headline text-headline-md tabular-nums">{baseline.overall} → {signals.overall}</span>
          </div>
        </div>
        <p className="hidden sm:block max-w-sm text-body-sm text-secondary-text">Estimate based on action verbs, concise wording, numbers, outcomes and standard sections.</p>
        <button className="desk-action" onClick={()=>document.getElementById('review-toolbar')?.scrollIntoView({block:'start'})}>↑ Tools</button>
      </div>}
      {suggestions.map((edit,i)=>{
        const state = choices[i];
        const st = starState(edit,cardMetrics(i));
        const focused = focusIdx===i;
        return (
          <article key={i} data-state={state} ref={el=>cardRefs.current[i]=el}
            className={'suggestion-card scroll-mt-32 bg-white-panel border-2 border-border-ink rounded-md offset-shadow p-gutter-lg flex flex-col gap-gutter-md transition-opacity ' + (state==='Reject'?'opacity-60':'') + (focused?' outline outline-2 outline-ink-primary outline-offset-2':'')}>
            <div className="flex flex-wrap items-center justify-between gap-gutter-sm">
              <div className="flex flex-wrap items-center gap-gutter-sm">
                <span className="font-label text-label-sm uppercase text-secondary-text">Suggestion {String(i+1).padStart(2,'0')} · {edit.section}</span>
                <span className="flex items-center gap-1" role="group" aria-label="STAR completeness">
                  {['S','T','A'].map(l=><span key={l} title="Structural cue present" className={'px-1.5 py-0.5 rounded-sm font-mono text-label-sm '+(st.substance?'bg-success-container border border-success text-on-success-container':'bg-light-grey border border-border-ink text-secondary-text')}>{l}</span>)}
                  <span className={'px-1.5 py-0.5 rounded-sm font-mono text-label-sm '+(st.rDone?'bg-success-container border border-success text-on-success-container':'bg-yellow-container border border-border-ink text-on-yellow-container')}
                    title={st.rDone?'Result metric supplied':'Add metric to complete Result'}>{st.rDone?'R ✓':'R?'}</span>
                </span>
                <span className="density-pill px-2 py-0.5 rounded-sm bg-warm-bg border border-border-ink font-mono text-label-sm text-secondary-text">{wordCount(edit.original_text)}w → {wordCount(substituted(edit,cardMetrics(i)))}w · +{st.filled} metric{st.filled===1?'':'s'}</span>
              </div>
              <span className={'status-pill px-2.5 py-0.5 rounded-full font-label text-label-sm ' + (state==='Accept'?'bg-success-container text-on-success-container':state==='Reject'?'bg-light-grey text-secondary-text':'hidden')}>{state==='Accept'?'Accepted':'Rejected'}</span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-gutter-md">
              <div className="bg-error-container border-l-4 border-error rounded-sm p-gutter-md">
                <span className="font-label text-label-sm uppercase text-on-error-container block">Original text</span>
                <p className="font-body text-body-md text-ink-primary mt-1">{edit.original_text}</p>
              </div>
              <div className="bg-success-container border-l-4 border-success rounded-sm p-gutter-md">
                <span className="font-label text-label-sm uppercase text-on-success-container block">Suggested version</span>
                <p className="font-body text-body-md text-ink-primary mt-1 leading-relaxed">
                  <SuggestedText text={edit.suggested_text} metrics={cardMetrics(i)} onMetric={(mi,v)=>setMetric(i,mi,v)} cardId={i}/>
                </p>
              </div>
            </div>

            <div className="bg-yellow-container border border-border-ink rounded-sm p-gutter-sm flex flex-col sm:flex-row sm:items-center justify-between gap-gutter-md">
              <div>
                <span className="font-label text-label-sm uppercase text-on-yellow-container block">Why this is better</span>
                <p className="font-body text-body-sm text-ink-primary mt-0.5">{edit.reason}</p>
              </div>
              <div className="flex items-center gap-gutter-sm shrink-0">
                <button type="button" onClick={()=>set({...choices,[i]:choices[i]==='Accept'?'': 'Accept'})}
                  className="px-gutter-md py-1.5 rounded-sm bg-success text-on-success border border-border-ink font-label text-label-sm inline-flex items-center gap-1">
                  <Check size={14}/>Accept</button>
                <button type="button" onClick={()=>set({...choices,[i]:choices[i]==='Reject'?'':'Reject'})}
                  className="px-gutter-md py-1.5 rounded-sm bg-white-panel text-ink-primary border border-border-ink font-label text-label-sm hover:bg-light-grey inline-flex items-center gap-1">
                  <X size={14}/>Reject</button>
              </div>
            </div>
          </article>
        );
      })}
    </section>
  </div>;
}

// Live STAR cue detection — deterministic keyword signals, not a score.
const STAR_CUES = {
  S: /\b(in (?:19|20)\d{2}|at [a-z]+ during|when|while|during|at that time|faced|context|background|the situation|at my (previous |last )?(role|job|company)|team was|project was)\b/i,
  T: /\b(task|goal|objective|needed to|responsible for|challenge|problem to solve|asked to|aimed to|had to|my role was)\b/i,
  A: /\b(i|we)\s+(built|led|designed|implemented|created|wrote|deployed|fixed|reduced|improved|architected|migrated|launched|negotiated|presented|collaborated|debugged|tested|analy[sz]ed|refactored|owned|drove|shipped|automated|optimized|mentored|coached|documented|communicated|aligned|prioriti[sz]ed|resolved|delivered)\b/i,
  R: /\d+\s?%|\b(result|outcome|impact|reduced|increased|improved|saved|cut|grew|delivered|achieved|\d+\s?%|\$\s?\d|\b\d+k\b|kpi|metric|faster|slower|before and after|ultimately)\b/i,
};

const SIGNAL_CUES = {
  'Root-Cause Diagnosis': /root cause|diagnos|isolat|identif|why it happened|because|traced|pinpoint|investigat|debugged|found that|turned out/i,
  'Technical Mechanism': /\b(i|we)\s+(built|led|designed|implemented|created|wrote|deployed|fixed|reduced|improved|architected|migrated|launched|automated|optimized|refactored|resolved|engineered|configured|scaled|migrated|patched|rolled out)\b|\b(api|pipeline|infrastructure|database|kubernetes|aws|docker|redis|kafka|microservices|ci\/cd|latency|throughput|uptime)\b/i,
  'Measured Impact': /\d+\s?%|\$\s?\d|\b\d+(\.\d+)?\s?(k|m|x|ms|sec|hrs?|users?|customers?|requests?|events?|deployments?)\b|reduced|increased|improved|saved|cut|grew|doubled|halved|eliminated|prevented|faster|slower/i,
  'Stakeholder Follow-up': /stakeholder|manager|customer|client|team|leadership|communicat|align|documented|follow.?up|presented|report|onboard|mentor|handoff|postmortem|retro|preventive|safeguard/i,
};

function cueScore(text, re){
  const hits = (text.match(new RegExp(re.source, re.flags.includes('g')?re.flags:re.flags+'g'))||[]).length;
  return Math.min(100, hits*34);
}
function starHits(text){
  return Object.fromEntries(Object.entries(STAR_CUES).map(([k,re])=>[k,re.test(text)]));
}

function answerScore(answer){
  const count=Object.values(starHits(answer)).filter(Boolean).length;
  return count*20 + (/\d+\s?(?:%|ms|hours?|users?|x\b)/i.test(answer)?20:0);
}

function Scorecard({answers,questions,restart}){
  const rows=questions.map((q,i)=>['Question '+(i+1),answerScore(answers[i]||'')]);
  const score=Math.round(rows.reduce((sum,row)=>sum+row[1],0)/rows.length);
  return <section className="bg-white-panel border-2 rounded-lg offset-shadow p-gutter-lg grid gap-5">
    <h2 className="font-display text-display-md">Interview scorecard</h2>
    <p className="font-mono text-display-lg bg-lavender-container rounded-md border-2 p-4">{score}/100</p>
    <p>Practice estimate based on four STAR cues and a measured result. Each cue earns 20 points per answer.</p>
    {rows.map(([label,value],i)=><div key={label} className="border-t pt-3">
      <p className="font-headline">{label} · {questions[i].competency} · {value}/100</p>
      <p className="text-body-sm">{questions[i].question}</p>
      <p className="font-mono text-label-sm">{Object.entries(starHits(answers[i]||'')).map(([k,v])=>k+(v?' ✓':' ?')).join(' · ')}</p>
    </div>)}
    <div className="flex gap-3 flex-wrap">
      <button className="desk-action" onClick={()=>exportScores('Defend your resume',score+'/100',rows)}>Download scorecard PNG</button>
      <button className="desk-action" onClick={restart}>Practice again</button>
    </div>
    <p className="text-body-sm">The PNG includes scores only.</p>
  </section>;
}

export function Interview({questions, feedback, savedWork, onWork, restart}) {
  const [index, select] = useState(savedWork?.index||0);
  const [answers, setAnswers] = useState(savedWork?.answers||{});
  const [reviews, setReviews] = useState(savedWork?.reviews||{});
  const [signals, setSignals] = useState(savedWork?.signals||{});
  const feedbackPanel=useRef(null);
  const [asking,setAsking] = useState(false);
  const [pace,setPace]=useState(savedWork?.pace||120);
  const [timerState, setTimerState] = useState(savedWork?.timerState||{i:index,on:true});
  const [timer, setTimer] = useState(savedWork?.timer||{i:index,left:pace});
  const q = questions[index], answer = answers[index] || '', review = reviews[index];
  const cues = starHits(answer);
  const metricCue = /\d+\s?(?:%|ms|hours?|users?|x\b)/i.test(answer);
  useEffect(()=>{
    onWork({index,answers,reviews,signals,pace,timer,timerState});
  },[index,answers,reviews,signals,pace,timer,timerState,onWork]);
  useEffect(()=>{
    if(review) feedbackPanel.current?.scrollIntoView({block:'start',behavior:'smooth'});
  },[review]);


  // 2:00 pacing timer per question — toggleable, resets on navigation.
  const timerOn = timerState.i===index && timerState.on;
  const timeLeft = timer.i===index ? timer.left : pace;
  useEffect(()=>{
    if(!timerOn || review || asking || !q || !timeLeft) return;
    const t = setTimeout(()=>setTimer(s=>({i:index,left:Math.max(0,(s.i===index?s.left:pace)-1)})),1000);
    return ()=>clearTimeout(t);
  },[index,timerOn,review,asking,q,timeLeft,pace]);
  const mm = String(Math.floor(timeLeft/60)).padStart(2,'0');
  const ss = String(timeLeft%60).padStart(2,'0');

  if(!q) return <Scorecard answers={answers} questions={questions} restart={restart}/>;
  const cueChips = [
    ['Situation', cues.S],
    ['Task',cues.T], ['Action', cues.A], ['Result',cues.R],
    ['Metric', metricCue],
  ];

  return <div className="flex flex-col gap-gutter-lg">
    {/* Question studio */}
    <section className="bg-white-panel border-2 border-border-ink rounded-lg offset-shadow p-gutter-lg flex flex-col gap-gutter-md">
      <div className="flex flex-wrap items-center justify-between gap-gutter-sm">
        <span className="font-label text-label-sm text-secondary-text tabular-nums">Question {index+1} of {questions.length}</span>
        <div className="flex items-center gap-gutter-xs">
          <span className="inline-flex items-end gap-1 h-4 px-1.5 py-0.5 rounded-sm bg-warm-bg border border-border-ink" aria-hidden="true">
            <span className="eq-bar w-1 h-full bg-lavender-accent"/>
            <span className="eq-bar w-1 h-full bg-lavender-accent" style={{animationDelay:'0.2s'}}/>
            <span className="eq-bar w-1 h-full bg-lavender-accent" style={{animationDelay:'0.4s'}}/>
            <span className="eq-bar w-1 h-full bg-lavender-accent" style={{animationDelay:'0.15s'}}/>
          </span>
          <span className="px-2.5 py-0.5 rounded-full bg-lavender-container text-on-lavender-container border border-lavender-accent font-label text-label-sm uppercase">{q.competency}</span>
        </div>
      </div>
      <div className="w-full h-2 rounded-full bg-light-grey border border-border-ink overflow-hidden">
        <div className="h-full bg-lavender-accent transition-all" style={{width:((index+1)/questions.length*100)+'%'}}/>
      </div>
      <div className="py-gutter-sm flex flex-col gap-gutter-sm">
        <h2 className="font-headline text-headline-lg text-ink-primary text-balance">{q.question}</h2>
        {q.evidence && <p className="font-label text-label-sm text-secondary-text">Grounded in: &ldquo;{q.evidence}&rdquo;</p>}
      </div>
      <div className="flex flex-col gap-gutter-sm">
        <div className="flex flex-wrap items-center justify-between gap-gutter-sm">
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="STAR cue detection">
            {cueChips.map(([label,hit])=>(
              <span key={label} className={'px-2 py-0.5 rounded-sm border font-mono text-label-sm ' + (hit?'bg-success-container border-success text-on-success-container':'bg-light-grey border-border-ink text-secondary-text')}
                title={hit?label+' cue detected':'No '+label+' cue detected yet'}>{label}{hit?' ✓':' ?'}</span>
            ))}
          </div>
          {index===0&&!review&&!answer&&<button type="button" className="underline font-label text-label-sm" aria-pressed={pace===100}
            onClick={()=>{
              const seconds=pace===120?100:120;
              setPace(seconds);setTimer({i:index,left:seconds});setTimerState({i:index,on:true});
            }}>{pace===100?'Use 2 min per answer':'5-minute challenge'}</button>}
          <button type="button" disabled={!!review||asking} title={timerOn?'Pause timer':'Resume timer'} onClick={()=>{
            if(!timeLeft) setTimer({i:index,left:pace});
            setTimerState({i:index,on:!timerOn||!timeLeft});
          }}
            className={'inline-flex items-center gap-1 px-2.5 py-0.5 rounded-sm border font-mono text-label-sm tabular-nums ' + (timerOn?'bg-ink-primary text-white-panel border-border-ink':'bg-light-grey border-border-ink text-ink-primary hover:bg-yellow-container')}>
            <IconTimer size={14} aria-hidden="true" />{mm}:{ss}
          </button>
        </div>
        <label htmlFor="answer-input" className="sr-only">Your interview answer</label>
        <textarea id="answer-input" rows={6} disabled={asking} maxLength={8000}
          placeholder="Take your time. Write your answer here..."
          className="w-full rounded-md border-2 border-border-ink bg-warm-bg p-gutter-md font-body text-body-md text-ink-primary placeholder:text-secondary-text focus:border-lavender-accent"
          value={answer} onChange={e=>{
            setAnswers({...answers,[index]:e.target.value});setReviews({...reviews,[index]:null});
          }}/>
        <div className="flex flex-wrap items-center justify-between gap-gutter-sm pt-gutter-xs">
          <button type="button" disabled={!answer.trim()||!!review||asking}
            onClick={async()=>{
              setAsking(true);
              const sig = Object.fromEntries(Object.entries(SIGNAL_CUES).map(([k,re])=>[k,cueScore(answer,re)]));
              setSignals({...signals,[index]:sig});
              await feedback({question:q.question,competency:q.competency,answer},data=>setReviews({...reviews,[index]:data}));
              setAsking(false);
            }}
            className="px-gutter-lg py-2.5 rounded-sm bg-ink-primary text-white-panel border border-border-ink offset-shadow-sm font-label text-label-lg hover:opacity-90 disabled:opacity-50">
            {asking?'Reviewing…':'Submit answer'}</button>
          <button type="button" disabled={!review||asking} onClick={()=>{
              select(index+1);setTimerState({i:index+1,on:true});
              window.scrollTo({top:0});
            }}
            className="inline-flex disabled:opacity-50 items-center gap-1 px-gutter-md py-2.5 rounded-sm bg-white-panel text-ink-primary border border-border-ink font-label text-label-sm hover:bg-lavender-container">
            {index===questions.length-1?'View scorecard':'Next question'}<IconArrowRight size={16} aria-hidden="true" /></button>
        </div>
      </div>
    </section>

    {/* Feedback */}
    {review && (
      <section ref={feedbackPanel} className="bg-white-panel border-2 border-border-ink rounded-lg offset-shadow p-gutter-lg flex flex-col gap-gutter-md animate-slide-in" aria-live="polite">
        <div className="flex flex-wrap items-center justify-between gap-gutter-sm border-b border-light-outline-variant pb-gutter-sm">
          <h3 className="font-headline text-headline-md text-ink-primary">Here&apos;s how you did.</h3>
          <span className="px-2 py-0.5 rounded-sm bg-lavender-container text-on-lavender-container font-label text-label-sm uppercase">Feedback ready</span>
        </div>
        {signals[index] && (
          <div className="bg-warm-bg border border-border-ink rounded-md p-gutter-md flex flex-col gap-gutter-sm">
            <span className="font-label text-label-sm uppercase text-secondary-text">Response Signal Breakdown</span>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-gutter-lg gap-y-gutter-sm">
              {Object.entries(SIGNAL_CUES).map(([label],si)=>{
                const val = signals[index][label]||0;
                const pctCls = ['text-on-success-container','text-on-lavender-container','text-on-success-container','text-on-yellow-container'][si];
                const barCls = ['bg-success','bg-lavender-accent','bg-success','bg-yellow-accent'][si];
                return (
                  <div key={label} className="flex flex-col gap-1">
                    <div className="flex justify-between font-label text-label-sm">
                      <span className="text-ink-primary">{label}</span>
                      <span className={'font-mono tabular-nums '+pctCls}>{val}%</span>
                    </div>
                    <div className="w-full h-2.5 rounded-sm border border-border-ink bg-white-panel overflow-hidden">
                      <div className={'bar-grow h-full '+barCls} style={{width:val+'%', animationDelay:(si*0.08)+'s'}}/>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-gutter-md">
          <div className="bg-success-container border border-success rounded-md p-gutter-md">
            <span className="font-label text-label-sm uppercase text-on-success-container block">What worked</span>
            <ul className="list-disc pl-5 text-body-md">{review.strengths.map((point,i)=><li key={i}>{point}</li>)}</ul>
          </div>
          <div className="bg-yellow-container border border-border-ink rounded-md p-gutter-md">
            <span className="font-label text-label-sm uppercase text-on-yellow-container block">What could improve</span>
            <ul className="list-disc pl-5 text-body-md">{review.gaps.map((point,i)=><li key={i}>{point}</li>)}</ul>
          </div>
        </div>
        {review.grounded_evidence?.length>0 && (
          <div className="bg-warm-bg border border-border-ink rounded-md p-gutter-md">
            <span className="font-label text-label-sm uppercase text-secondary-text block">Evidence from your answer</span>
            {review.grounded_evidence.map((s,i)=><blockquote key={i} className="font-mono text-body-sm text-ink-primary mt-1 border-l-4 border-lavender-accent pl-gutter-sm">&ldquo;{s}&rdquo;</blockquote>)}
          </div>
        )}
        <div className="bg-warm-bg border rounded-sm p-4">
          <h4 className="font-headline">Stronger answer example</h4>
          <p>{review.stronger_answer||'When [context], I needed to [goal]. I [specific action], which led to [verified outcome].'}</p>
        </div>
        {review.follow_up_question && (
          <div className="bg-lavender-container border border-lavender-accent rounded-md p-gutter-md">
            <span className="font-label text-label-sm uppercase text-on-lavender-container block">Suggested follow-up</span>
            <p className="font-body text-body-md text-ink-primary mt-1">{review.follow_up_question}</p>
          </div>
        )}
      </section>
    )}
  </div>;
}
