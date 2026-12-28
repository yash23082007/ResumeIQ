'use client';

import { useEffect, useRef, useState } from 'react';
import { Check, X, Download } from 'lucide-react';
import { exportAPI, analysisAPI, getApiErrorMessage } from '@/services/api';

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
  const push = ()=>{ if(cur.lines.join('').trim()) blocks.push(cur); };
  for(const raw of lines){
    const line = raw.trim();
    const isHead = line.length>2 && line.length<48 && /^[A-Z][A-Z0-9 &/·—–\-]+$/.test(line) && /[A-Z]{3}/.test(line);
    if(isHead){
      push();
      const up = line.toUpperCase();
      const label = /SUMM|PROFILE|OBJECTIVE/.test(up) ? 'Summary'
        : /EXPERIENCE|EMPLOYMENT|WORK HISTORY|POSITIONS/.test(up) ? 'Experience'
        : /EDUCATION|ACADEMIC/.test(up) ? 'Education'
        : /SKILL|TOOL|TECH/.test(up) ? 'Skills'
        : /PROJECT/.test(up) ? 'Projects'
        : /CERTIF|AWARD|HONOR|PUBLICATION/.test(up) ? 'Credentials'
        : line;
      cur = {label, lines:[]};
    } else {
      cur.lines.push(line);
    }
  }
  push();
  return blocks.filter(b=>b.lines.some(l=>l));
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
const RESUME_SECTIONS = new Set(['Summary','Experience','Education','Skills','Projects','Credentials']);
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
      {rest.map(b=>(
        <div key={b.label}>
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
  const cats = {};
  for(const x of items){
    const name = (x.category||'General').trim() || 'General';
    (cats[name] ||= {name, counts:{critical:0,high:0,medium:0,low:0}}).counts[x.severity] = (cats[name].counts[x.severity]||0)+1;
  }
  return Object.values(cats).sort((a,b)=>ORDER.reduce((n,s)=>n+b.counts[s],0)-ORDER.reduce((n,s)=>n+a.counts[s],0)).slice(0,4);
}

// Radar axes backed by real analysis subScores (null = not measured, e.g. no JD).
// Labels/order match the mockup pentagon: SCALE, ATS, CLARITY, IMPACT, OWN.
const AXES = [
  {key:'keywords', label:'SCALE',  match:/keyword|relevance|role|jd|domain|missing skill|target|scale|scope/i},
  {key:'ats',      label:'ATS',     match:/ats|pars|applicant|layout|section order|header|contact info|machine/i},
  {key:'clarity',  label:'CLARITY', match:/clarity|readab|generic|wordy|style|grammar|clich|jargon|passion|summary/i},
  {key:'impact',   label:'IMPACT',  match:/impact|quantif|metric|bullet|verb|achievement|result|claim|passive|ownership|unsubstantiated|responsibilit/i},
  {key:'format',   label:'OWN',     match:/format|consisten|length|verbose|verbosity|detail|structure|education|skill|redundan|section|owner/i},
];

// Mockup pentagon geometry (viewBox 160×140, center 80,70) — fixed points,
// data vertices interpolate from center toward each outer vertex by score.
const CX=80, CY=70;
const OUTER = [[80,14],[142,58],[118,126],[42,126],[18,58]];
const INNER = [[80,41],[111,63],[99,97],[61,97],[49,63]];
const SPokes = OUTER.map(([x,y])=><line key={x+'-'+y} x1={CX} y1={CY} x2={x} y2={y} stroke="#D4D4D0" strokeWidth="1"/>);
const OUTER_PTS = OUTER.map(p=>p.join(',')).join(' ');
const INNER_PTS = INNER.map(p=>p.join(',')).join(' ');
const LABEL_POS = [[80,9,'middle'],[147,57,'start'],[122,137,'middle'],[38,137,'middle'],[13,57,'end']];
const lerp = (o,v)=>[CX+(o[0]-CX)*v/100, CY+(o[1]-CY)*v/100];

function AxisRadar({axes, items, active, onSelect}){
  const vals = AXES.map(a=>axes?.[a.key]);
  const scored = vals.filter(v=>typeof v==='number');
  const mean = scored.length ? Math.round(scored.reduce((a,b)=>a+b,0)/scored.length) : null;
  // Unmeasured axes plot at the mean so the pentagon keeps its shape.
  const plotVal = i => typeof vals[i]==='number' ? Math.max(0,Math.min(100,vals[i])) : (mean ?? 0);
  const dataPts = OUTER.map((o,i)=>lerp(o,plotVal(i)).map(n=>n.toFixed(1)).join(',')).join(' ');
  return (
    <div className="bg-warm-bg border border-border-ink rounded-sm p-gutter-sm flex flex-col items-center gap-1 w-full max-w-[220px]">
      <svg viewBox="0 0 160 140" className="w-36 h-32" role="img"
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
            <g key={a.key} role="button" tabIndex={0} aria-label={'Filter findings by '+a.label+(na?' (not measured)':' '+Math.round(vals[i]))}
              aria-pressed={isActive} className="cursor-pointer"
              onClick={()=>!na && onSelect(isActive?'all':a.key)}
              onKeyDown={e=>{if((e.key==='Enter'||e.key===' ')){e.preventDefault();!na&&onSelect(isActive?'all':a.key)}}}>
              <circle cx={x} cy={y} r={isActive?5:3} fill={na?'#D4D4D0':plotVal(i)>=70?'#181818':'#F15A38'} stroke={isActive?'#F15A38':'none'} strokeWidth="2"/>
              <text x={LABEL_POS[i][0]} y={LABEL_POS[i][1]} textAnchor={LABEL_POS[i][2]}
                fontFamily="IBM Plex Mono, monospace" fontSize="8" fontWeight="700"
                fill={na?'#A3A3A0':(isActive||plotVal(i)<70)?'#8E251A':'#111111'}>{a.label}</text>
            </g>
          );
        })}
      </svg>
      <div className="flex flex-wrap items-center justify-center gap-1 pt-1" role="group" aria-label="Filter findings by radar axis">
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
      </div>
    </div>
  );
}

export function Review({items, source, onFixImprove, axes}) {
  const [filter, setFilter] = useState('all');
  const [axis, setAxis] = useState('all');
  const [selected, setSelected] = useState(0);
  const [view, setView] = useState('verbatim'); // verbatim | scan | ats
  const paper = useRef(null);
  const counts = sevCounts(items);
  const axisRe = axis==='all' ? null : AXES.find(a=>a.key===axis)?.match;
  const axisItems = axisRe ? items.filter(x=>axisRe.test(x.category||'')) : items;
  const shown = axisItems.map((x,i)=>({x,i:items.indexOf(x)})).filter(({x})=>filter==='all'||x.severity===filter);
  const sevTotal = ORDER.reduce((n,s)=>n+counts[s],0) || 1;
  const urgent = counts.critical+counts.high;
  const urgentPct = Math.round(urgent/sevTotal*100);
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
          <AxisRadar axes={axes} items={items} active={axis} onSelect={setAxis}/>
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
                <button key={c.name} type="button" onClick={()=>setFilter(top)}
                  className="flex items-center justify-between px-gutter-sm py-1.5 rounded-sm bg-warm-bg border border-border-ink text-left">
                  <span className="font-label text-label-sm text-ink-primary truncate">{c.name}</span>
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
          <button key={level} type="button" role="tab" aria-selected={active} onClick={()=>setFilter(level)}
            className={'px-gutter-md py-2 rounded-sm border border-border-ink font-label text-label-sm transition-colors ' + (active?'bg-ink-primary text-white-panel':'bg-white-panel text-ink-primary '+(level==='critical'?'hover:bg-error-container':level==='high'?'hover:bg-orange-container':level==='medium'?'hover:bg-yellow-container':'hover:bg-light-grey'))}>
            {level==='all'?'All Findings':level[0].toUpperCase()+level.slice(1)} ({n})
          </button>
        );
      })}
    </div>

    {/* Findings + resume preview */}
    <section className="grid grid-cols-1 lg:grid-cols-12 gap-gutter-lg items-start">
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
                  ? <button type="button" onClick={onFixImprove} className="font-label text-label-sm text-ink-primary underline hover:text-on-orange-container">Fix in Improve →</button>
                  : <span/>}
                <button type="button" onClick={()=>{setSelected(i);jump(i);paper.current?.scrollIntoView({block:'nearest'})}} className="font-label text-label-sm text-on-orange-container underline">Highlight passage in resume →</button>
              </div>
            </article>
          );
        })}
      </div>

      {/* Resume preview: verbatim / evidence scan / ATS parse order */}
      <aside className="lg:col-span-5 bg-white-panel border-2 border-border-ink rounded-md offset-shadow p-gutter-lg lg:sticky lg:top-6">
        <div className="flex flex-wrap items-center justify-between gap-gutter-xs border-b border-light-outline-variant pb-gutter-sm mb-gutter-md">
          <span className="font-label text-label-sm uppercase text-secondary-text">Resume Preview · Verbatim</span>
          <div className="flex flex-wrap items-center gap-gutter-xs">
            <button type="button" onClick={()=>setView(view==='scan'?'verbatim':'scan')} aria-pressed={view==='scan'}
              className={'inline-flex items-center gap-1 px-2 py-0.5 rounded-sm border font-mono text-label-sm ' + (view==='scan'?'bg-ink-primary text-white-panel border-border-ink':'bg-yellow-container border-border-ink text-on-yellow-container hover:bg-yellow-accent')}>
              <span className="material-symbols-outlined text-[14px]" aria-hidden="true">visibility</span>
              6-Sec Scan
            </button>
            <button type="button" onClick={()=>setView(view==='ats'?'verbatim':'ats')} aria-pressed={view==='ats'}
              className={'inline-flex items-center gap-1 px-2 py-0.5 rounded-sm border font-mono text-label-sm ' + (view==='ats'?'bg-ink-primary text-white-panel border-border-ink':'bg-light-grey border-border-ink text-ink-primary hover:bg-lavender-container')}>
              <span className="material-symbols-outlined text-[14px]" aria-hidden="true">terminal</span>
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
                <p key={bi}><span className={tagCls+' font-bold'}>[{String(bi+1).padStart(2,'0')} {b.label.toUpperCase()}]</span> {b.lines.find(l=>l)||'—'}</p>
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

export function Improve({suggestions, resume, text, apply}) {
  const [choices,set] = useState({});
  const [metrics,setMetrics] = useState({});
  const [previewOn,setPreviewOn] = useState(false);
  const [saving,setSaving] = useState(false);
  const [err,setErr] = useState('');
  const [focusIdx,setFocusIdx] = useState(0);
  const [signals,setSignals] = useState(null); // {overall, ownership, metrics, clarity}
  const [saved,setSaved] = useState(false);
  const cardRefs = useRef([]);
  const acceptedIdx = suggestions.map((_,i)=>i).filter(i=>choices[i]==='Accept');
  const reviewed = Object.values(choices).filter(Boolean).length;
  const accCount = acceptedIdx.length, rejCount = reviewed-accCount;

  // Load the latest completed analysis once for real axis signals.
  useEffect(()=>{
    let active = true;
    analysisAPI.list().then(async ({data})=>{
      const mine = (data||[]).filter(a=>a.resumeId===resume.id && a.status==='completed')
        .sort((a,b)=>new Date(b.createdAt)-new Date(a.createdAt))[0];
      if(!mine) return;
      const {data:detail} = await analysisAPI.get(mine.id);
      if(!active || !detail) return;
      const subs = detail.subScores||{};
      const bullets = detail.findings?.impact?.bullets||[];
      const quantified = bullets.filter(b=>b.quantified).length;
      const strong = bullets.filter(b=>b.verbTier && b.verbTier!=='weak').length;
      setSignals({
        overall: detail.overallScore!=null?Math.round(detail.overallScore):null,
        ownership: bullets.length?Math.round(strong/bullets.length*100):null,
        metrics: bullets.length?Math.round(quantified/bullets.length*100):null,
        clarity: subs.readability!=null?Math.round(subs.readability):null,
      });
    }).catch(()=>{});
    return ()=>{active=false};
  },[resume.id]);

  // Keyboard review: J/K step between cards, A accept, R reject.
  useEffect(()=>{
    function onKey(e){
      if(e.metaKey||e.ctrlKey||e.altKey) return;
      const t = e.target;
      if(t && (t.tagName==='INPUT'||t.tagName==='TEXTAREA'||t.tagName==='SELECT'||t.isContentEditable)) return;
      if(!suggestions.length) return;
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
        set(s=>({...s,[focusIdx]: k==='a'?'Accept':'Reject'}));
      }
    }
    window.addEventListener('keydown',onKey);
    return ()=>window.removeEventListener('keydown',onKey);
  },[suggestions.length,focusIdx]);

  function setMetric(i,mi,v){
    setMetrics(m=>({...m,[i]:[...(m[i]||[]).slice(0,mi),v,...(m[i]||[]).slice(mi+1)]}));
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
    try{ await apply(buildPayload()); setSaved(true); setTimeout(()=>setSaved(false),4000); }
    catch(e){ setErr(getApiErrorMessage(e)); }
    finally{ setSaving(false); }
  }

  async function doExport(fmt){
    setErr('');
    try{
      const {data}=await exportAPI.resumeFile(resume.id,fmt);
      const a=document.createElement('a');
      a.href=URL.createObjectURL(data);
      a.download='resume-v'+resume.version+'.'+fmt;
      a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);
    }catch(e){ setErr(getApiErrorMessage(e)); }
  }

  return <div className="flex flex-col gap-gutter-lg">
    {/* Toolbar */}
    <section className="bg-white-panel border-2 border-border-ink rounded-md offset-shadow-sm p-gutter-md flex flex-wrap items-center justify-between gap-gutter-md">
      <div className="flex flex-wrap items-center gap-gutter-sm">
        <button type="button" disabled={!suggestions.length}
          onClick={()=>{if(window.confirm('Accept all suggestions, including any you rejected?')) set(Object.fromEntries(suggestions.map((_,i)=>[i,'Accept'])));}}
          className="px-gutter-md py-2 rounded-sm bg-success-container text-on-success-container border border-success font-label text-label-sm hover:opacity-90 disabled:opacity-50">Accept all</button>
        <button type="button" disabled={!suggestions.length}
          onClick={()=>set(Object.fromEntries(suggestions.map((_,i)=>[i,'Reject'])))}
          className="px-gutter-md py-2 rounded-sm bg-light-grey text-ink-primary border border-border-ink font-label text-label-sm hover:bg-error-container disabled:opacity-50">Reject all</button>
      </div>
      <div className="flex flex-wrap items-center gap-gutter-sm">
        <button type="button" aria-pressed={previewOn} onClick={()=>setPreviewOn(!previewOn)}
          className="inline-flex items-center gap-1 px-gutter-md py-2 rounded-sm bg-lavender-container text-on-lavender-container border border-lavender-accent font-label text-label-sm hover:opacity-90"><span className="material-symbols-outlined text-[16px]" aria-hidden="true">article</span>Live Preview</button>
        <button type="button" disabled={!acceptedIdx.length||saving} onClick={saveVersion}
          className="px-gutter-md py-2 rounded-sm bg-ink-primary text-white-panel border border-border-ink offset-shadow-sm font-label text-label-sm hover:opacity-90 disabled:opacity-50">{saving?'Saving…':'Save new version'}</button>
        <button type="button" onClick={()=>doExport('pdf')}
          className="px-gutter-md py-2 rounded-sm bg-white-panel text-ink-primary border border-border-ink font-label text-label-sm hover:bg-light-grey inline-flex items-center gap-1"><Download size={13}/>Export resume</button>
      </div>
    </section>

    {/* Progress + status + real signal meters */}
    <section className="bg-white-panel border-2 border-border-ink rounded-md offset-shadow-sm p-gutter-md grid grid-cols-1 md:grid-cols-12 gap-gutter-md items-center">
      <div className="md:col-span-5 flex flex-col gap-1.5">
        <div className="flex items-center justify-between">
          <span className="font-label text-label-sm uppercase text-secondary-text">Review Progress</span>
          <div className="flex items-center gap-gutter-xs">
            {signals?.overall!=null && <span className="font-mono text-label-sm px-1.5 py-0.5 rounded-sm bg-yellow-container border border-border-ink text-on-yellow-container tabular-nums">Score: {signals.overall}{acceptedIdx.length?` → +${acceptedIdx.length} edits`:''}</span>}
            <span className="font-mono text-label-sm text-ink-primary tabular-nums">{reviewed} / {suggestions.length} reviewed</span>
          </div>
        </div>
        <div className="w-full h-3 rounded-sm border border-border-ink bg-warm-bg overflow-hidden flex">
          <div className="h-full bg-success transition-all" style={{width:(accCount/(suggestions.length||1)*100)+'%'}}/>
          <div className="h-full bg-light-grey transition-all" style={{width:(rejCount/(suggestions.length||1)*100)+'%'}}/>
        </div>
        {err && <p role="alert" className="font-body text-body-sm text-on-error-container bg-error-container border border-error rounded-sm px-gutter-sm py-1 w-fit">{err}</p>}
        {!suggestions.length && <p className="bg-warm-bg border border-border-ink rounded-sm p-gutter-md font-body text-body-sm text-secondary-text">No edits passed the source and number checks.</p>}
      </div>
      <div className="md:col-span-7 grid grid-cols-3 gap-gutter-sm">
        {[['Ownership',signals?.ownership,'bg-yellow-accent'],['Metrics',signals?.metrics,'bg-orange-accent'],['Clarity',signals?.clarity,'bg-success']].map(([label,val,bar])=>(
          <div key={label} className="border border-border-ink rounded-sm p-2 bg-warm-bg">
            <div className="flex items-center justify-between">
              <span className="font-label text-label-sm text-secondary-text">{label}</span>
              <span className="font-mono text-label-sm text-ink-primary tabular-nums">{val!=null?val+'%':'—'}</span>
            </div>
            <div className="w-full h-2 mt-1 rounded-sm border border-border-ink bg-white-panel overflow-hidden">
              <div className={'h-full transition-all duration-300 '+bar} style={{width:(val??0)+'%'}}/>
            </div>
          </div>
        ))}
      </div>
    </section>
    {/* Save confirmation banner */}
    {saved && (
      <div role="status" className="bg-success-container border-2 border-success rounded-md p-gutter-md flex items-center justify-between animate-slide-in">
        <span className="flex items-center gap-gutter-sm"><span className="material-symbols-outlined text-on-success-container text-[20px]" aria-hidden="true">check_circle</span><span className="font-body text-body-md text-on-success-container">Your updated resume has been saved.</span></span>
        <span className="font-label text-label-sm text-on-success-container">v{resume.version+1} created</span>
      </div>
    )}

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
        <ResumeDoc text={previewText()} mark={t=>{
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
      {suggestions.map((edit,i)=>{
        const state = choices[i];
        const st = starState(edit,cardMetrics(i));
        const focused = focusIdx===i;
        return (
          <article key={i} data-state={state} ref={el=>cardRefs.current[i]=el}
            className={'suggestion-card bg-white-panel border-2 border-border-ink rounded-md offset-shadow p-gutter-lg flex flex-col gap-gutter-md transition-opacity ' + (state==='Reject'?'opacity-60':'') + (focused?' outline outline-2 outline-ink-primary outline-offset-2':'')}>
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
  S: /\b(when|while|during|at that time|faced|context|background|the situation|at my (previous |last )?(role|job|company)|team was|project was)\b/i,
  T: /\b(task|goal|objective|needed to|responsible for|challenge|problem to solve|asked to|aimed to|had to|my role was)\b/i,
  A: /\b(i|we)\s+(built|led|designed|implemented|created|wrote|deployed|fixed|reduced|improved|architected|migrated|launched|negotiated|presented|collaborated|debugged|tested|analy[sz]ed|refactored|owned|drove|shipped|automated|optimized|mentored|coached|documented|communicated|aligned|prioriti[sz]ed|resolved|delivered)\b/i,
  R: /\b(result|outcome|impact|reduced|increased|improved|saved|cut|grew|delivered|achieved|\d+\s?%|\$\s?\d|\b\d+k\b|kpi|metric|faster|slower|before and after|ultimately)\b/i,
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

export function Interview({questions, feedback}) {
  const [index, select] = useState(0);
  const [answers, setAnswers] = useState({});
  const [reviews, setReviews] = useState({});
  const [signals, setSignals] = useState({});
  const [asking,setAsking] = useState(false);
  const [timerState, setTimerState] = useState({i:-1,on:false});
  const [timer, setTimer] = useState({i:0,left:120});
  const q = questions[index], answer = answers[index] || '', review = reviews[index];
  const cues = starHits(answer);
  const metricCue = /\d/.test(answer);

  // 2:00 pacing timer per question — toggleable, resets on navigation.
  const timerOn = timerState.i===index && timerState.on;
  const timeLeft = timer.i===index ? timer.left : 120;
  useEffect(()=>{
    if(!timerOn || review || asking) return;
    const t = setInterval(()=>setTimer(s=>({i:index,left:Math.max(0,(s.i===index?s.left:120)-1)})),1000);
    return ()=>clearInterval(t);
  },[index,timerOn,review,asking]);
  const mm = String(Math.floor(timeLeft/60)).padStart(2,'0');
  const ss = String(timeLeft%60).padStart(2,'0');

  const cueChips = [
    ['Situation', cues.S],
    ['Action', cues.A],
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
          <button type="button" onClick={()=>{ if(timerOn){setTimerState({i:index,on:false});} else {setTimer({i:index,left:120});setTimerState({i:index,on:true});} }}
            className={'inline-flex items-center gap-1 px-2.5 py-0.5 rounded-sm border font-mono text-label-sm tabular-nums ' + (timerOn?'bg-ink-primary text-white-panel border-border-ink':'bg-yellow-container border-border-ink text-on-yellow-container hover:bg-yellow-accent')}>
            <span className="material-symbols-outlined text-[14px]" aria-hidden="true">timer</span>{mm}:{ss}
          </button>
        </div>
        <label htmlFor="answer-input" className="sr-only">Your interview answer</label>
        <textarea id="answer-input" rows={6} maxLength={8000}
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
          <button type="button" onClick={()=>select((index+1)%questions.length)}
            className="inline-flex items-center gap-1 px-gutter-md py-2.5 rounded-sm bg-white-panel text-ink-primary border border-border-ink font-label text-label-sm hover:bg-lavender-container">
            Next question<span className="material-symbols-outlined text-[16px]" aria-hidden="true">arrow_forward</span></button>
        </div>
      </div>
    </section>

    {/* Feedback */}
    {review && (
      <section className="bg-white-panel border-2 border-border-ink rounded-lg offset-shadow p-gutter-lg flex flex-col gap-gutter-md animate-slide-in" aria-live="polite">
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
            <p className="font-body text-body-md text-ink-primary mt-1">{review.strengths.join(' ')}</p>
          </div>
          <div className="bg-yellow-container border border-border-ink rounded-md p-gutter-md">
            <span className="font-label text-label-sm uppercase text-on-yellow-container block">What could improve</span>
            <p className="font-body text-body-md text-ink-primary mt-1">{review.gaps.join(' ')}</p>
          </div>
        </div>
        {review.grounded_evidence?.length>0 && (
          <div className="bg-warm-bg border border-border-ink rounded-md p-gutter-md">
            <span className="font-label text-label-sm uppercase text-secondary-text block">Evidence from your answer</span>
            {review.grounded_evidence.map((s,i)=><blockquote key={i} className="font-mono text-body-sm text-ink-primary mt-1 border-l-4 border-lavender-accent pl-gutter-sm">&ldquo;{s}&rdquo;</blockquote>)}
          </div>
        )}
        {review.follow_up_question && (
          <div className="bg-lavender-container border border-lavender-accent rounded-md p-gutter-md">
            <span className="font-label text-label-sm uppercase text-on-lavender-container block">Practical suggestions &amp; stronger framing</span>
            <p className="font-body text-body-md text-ink-primary mt-1">{review.follow_up_question}</p>
          </div>
        )}
      </section>
    )}
  </div>;
}
