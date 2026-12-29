'use client';

import {EllipsisVertical as IconEllipsisVertical, FileText as IconFileText, Folder as IconFolder, House as IconHouse, Plus as IconPlus} from 'lucide-react';
import { useState, useEffect, useContext } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import {
  X, FileUp, Loader2
} from 'lucide-react';
import { AuthContext } from '@/context/AuthContext';
import { resumeAPI, analysisAPI, exportAPI, getApiErrorMessage } from '@/services/api';


// Minimal line-level diff for version comparison (LCS on trimmed lines).
function fmtDate(d){
  return d ? new Date(d).toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric'}) : '—';
}
function fmtDateShort(d){
  return d ? new Date(d).toLocaleDateString('en-US',{month:'short',day:'numeric'}) : '—';
}
function lineDiff(a, b){
  const A = a.split('\n'), B = b.split('\n');
  const n = A.length, m = B.length;
  const dp = Array.from({length:n+1},()=>new Uint16Array(m+1));
  for(let i=n-1;i>=0;i--) for(let j=m-1;j>=0;j--)
    dp[i][j] = A[i]===B[j] ? dp[i+1][j+1]+1 : Math.max(dp[i+1][j],dp[i][j+1]);
  const out = {removed:[], added:[]};
  let i=0,j=0;
  while(i<n && j<m){
    if(A[i]===B[j]){i++;j++;}
    else if(dp[i+1][j]>=dp[i][j+1]){out.removed.push(A[i]);i++;}
    else {out.added.push(B[j]);j++;}
  }
  while(i<n) out.removed.push(A[i++]);
  while(j<m) out.added.push(B[j++]);
  return out;
}

export default function MyResumes() {
  const { user, isMounted, authLoading } = useContext(AuthContext);
  const router = useRouter();

  const [resumes, setResumes] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState('updated');
  const [drawer, setDrawer] = useState(null); // {resume, versions, loading}
  const [activity, setActivity] = useState([]);
  const [diff, setDiff] = useState(null); // {aLabel,bLabel,removed,added,loading}
  const [exportMsg, setExportMsg] = useState('');

  useEffect(() => {
    if (isMounted && !authLoading && !user) router.push('/auth');
  }, [user, isMounted, authLoading, router]);

  const fetchResumes = () => {
    setLoadError('');
    resumeAPI.list()
      .then(({ data }) => {
        const groups = new Map();
        for (const row of data) {
          const key = row.versionGroupId || row.id;
          const previous = groups.get(key);
          const latest = previous && previous.version >= row.version ? previous : row;
          groups.set(key, {...latest, versionCount:(previous?.versionCount || 0)+1});
        }
        setResumes([...groups.values()]);
        setLoading(false);
      })
      .catch((err) => {
        setLoadError(getApiErrorMessage(err, 'Workspace data could not be loaded.'));
        setLoading(false);
      });
  };
  useEffect(() => {
    if (authLoading || !user) return;
    const t = window.setTimeout(() => {
      fetchResumes();
      analysisAPI.list().then(({data})=>setActivity(data.slice(0,4))).catch(()=>{});
    }, 0);
    return () => window.clearTimeout(t);
  }, [authLoading, user]);

  async function openVersions(resume) {
    setDrawer({ resume, versions: null });
    setDiff(null);
    try {
      const { data } = await resumeAPI.getVersions(resume.id);
      setDrawer(d => d && d.resume.id === resume.id ? { ...d, versions: data } : d);
    } catch {
      setDrawer(d => d && ({ ...d, versions: [] }));
    }
  }

  async function compareVersions(prev, next){
    if(diff?.loading) return;
    setDiff({aLabel:'v'+prev.version,bLabel:'v'+next.version,removed:[],added:[],loading:true});
    try {
      const [ra, rb] = await Promise.all([resumeAPI.get(prev.id), resumeAPI.get(next.id)]);
      const d = lineDiff(ra.data.rawText||'', rb.data.rawText||'');
      setDiff({aLabel:'v'+prev.version,bLabel:'v'+next.version,
        removed:d.removed.filter(l=>l.trim()).slice(0,30),
        added:d.added.filter(l=>l.trim()).slice(0,30),loading:false});
    } catch {
      setDiff(null);
    }
  }

  async function doExport(resumeId, fmt) {
    try {
      const { data } = await exportAPI.resumeFile(resumeId, fmt);
      const a = document.createElement('a');
      const url = URL.createObjectURL(data);
      a.href = url;
      a.download = `resume-${fmt}.${fmt}`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err) {
      alert(getApiErrorMessage(err, 'Export failed.'));
    }
  }

  const filtered = resumes.filter(r =>
    (r.fileName || r.label || 'Untitled Resume').toLowerCase().includes(searchQuery.toLowerCase())
  ).sort((a, b) => {
    if (sortBy === 'name') return (a.fileName || '').localeCompare(b.fileName || '');
    if (sortBy === 'version') return b.versionCount - a.versionCount;
    return new Date(b.createdAt || 0) - new Date(a.createdAt || 0);
  });

  const initials = (user?.email || '?').slice(0, 2).toUpperCase();

  return (
    <div className="min-h-screen bg-warm-bg text-ink-primary font-body flex flex-col pb-20 md:pb-0">
      <header className="max-w-6xl w-full mx-auto px-gutter-md md:px-gutter-lg h-16 flex items-center justify-between">
        <div className="flex items-center gap-gutter-lg">
          <Link href="/" className="flex items-center gap-gutter-sm" aria-label="ResumeIQ home">
            <span className="w-8 h-8 rounded-sm bg-ink-primary text-white-panel border-2 border-border-ink flex items-center justify-center font-mono text-label-lg font-bold">IQ</span>
            <span className="font-headline text-title-md text-ink-primary">ResumeIQ</span>
          </Link>
          <nav aria-label="Primary" className="hidden md:flex items-center gap-gutter-md">
            <Link href="/" className="px-gutter-sm py-1.5 rounded-sm font-label text-label-sm text-secondary-text hover:text-ink-primary">Home</Link>
            <span aria-current="page" className="px-gutter-sm py-1.5 rounded-sm bg-white-panel border border-border-ink offset-shadow-sm font-label text-label-sm text-ink-primary">My Resumes</span>
          </nav>
        </div>
        <Link href="/settings" aria-label="Account settings" className="flex items-center gap-gutter-xs px-2 py-1 rounded-full bg-white-panel border border-border-ink offset-shadow-sm hover:bg-light-grey">
          <span className="w-7 h-7 rounded-full bg-lavender-container text-on-lavender-container border border-lavender-accent flex items-center justify-center font-mono text-label-sm font-bold">{initials}</span>
          <span className="hidden sm:inline font-label text-label-sm text-ink-primary pr-1">{user?.email?.split('@')[0]}</span>
        </Link>
      </header>

      <main className="max-w-6xl w-full mx-auto px-gutter-md md:px-gutter-lg py-gutter-lg flex-1 flex flex-col gap-gutter-lg">
        <section className="flex flex-col md:flex-row md:items-end justify-between gap-gutter-md border-b-2 border-border-ink pb-gutter-lg">
          <div>
            <h1 className="font-display text-display-md-mobile md:text-display-md text-ink-primary">Your work, your versions.</h1>
            <p className="font-body text-body-lg text-secondary-text mt-1">Every version tells a part of your professional story.</p>
          </div>
          <Link href="/" className="inline-flex items-center gap-gutter-xs px-gutter-md py-2.5 rounded-sm bg-ink-primary text-white-panel border border-border-ink offset-shadow-sm font-label text-label-sm self-start md:self-auto hover:opacity-90"><IconPlus size={18} aria-hidden="true" />Add new resume</Link>
        </section>

        {/* Search & sort */}
        <section className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-gutter-md">
          <div className="relative flex-1 max-w-md">
            <label htmlFor="search-resumes" className="sr-only">Search resumes</label>
            <input id="search-resumes" type="search" placeholder="Search by filename..."
              className="w-full rounded-sm border-2 border-border-ink bg-white-panel px-gutter-md py-2 font-body text-body-md text-ink-primary placeholder:text-secondary-text focus:border-ink-primary focus:ring-0"
              value={searchQuery} onChange={e=>setSearchQuery(e.target.value)}/>
          </div>
          <div className="flex items-center gap-gutter-sm">
            <label htmlFor="sort-resumes" className="font-label text-label-sm text-secondary-text">Sort:</label>
            <select id="sort-resumes" value={sortBy} onChange={e=>setSortBy(e.target.value)}
              className="appearance-none rounded-sm border-2 border-border-ink bg-white-panel px-gutter-sm py-2 font-label text-label-sm text-ink-primary focus:ring-0">
              <option value="updated">Last updated</option>
              <option value="name">Filename (A–Z)</option>
              <option value="version">Version count</option>
            </select>
          </div>
        </section>

        {/* Recent version activity */}
        {activity.length>0 && (
          <section className="bg-white-panel border-2 border-border-ink rounded-md offset-shadow-sm p-gutter-md flex flex-col gap-gutter-sm">
            <div className="flex flex-wrap items-center justify-between gap-gutter-sm">
              <span className="font-label text-label-sm uppercase text-secondary-text">Recent Version Activity</span>
              <span className="font-mono text-label-sm text-ink-primary tabular-nums">{activity.length} recent</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-gutter-sm pt-1">
              {activity.map(a=>{
                const score = a.overallScore!=null ? Math.round(a.overallScore) : null;
                const sq = score==null ? 'bg-light-grey'
                  : score>=80 ? 'bg-success'
                  : score>=60 ? 'bg-yellow-accent'
                  : 'bg-orange-accent';
                return (
                  <div key={a.id} className="border border-border-ink rounded-sm bg-warm-bg p-gutter-sm flex flex-col gap-1">
                    <div className="flex items-center justify-between">
                      <span className="inline-flex items-center gap-1.5 font-mono text-label-sm text-ink-primary tabular-nums">
                        <span className={'w-2.5 h-2.5 rounded-sm border border-border-ink inline-block '+sq} aria-hidden="true"/>
                        {fmtDateShort(a.createdAt)}
                      </span>
                      <span className="font-mono text-label-sm text-secondary-text tabular-nums">{score!=null?score+'%':(a.status||'—')}</span>
                    </div>
                    <p className="font-body text-body-sm text-ink-primary truncate">{a.resumeName||'Untitled Resume'}</p>
                    <span className="font-label text-label-sm text-secondary-text truncate">{a.jobTitle?('Targeted: '+a.jobTitle):(a.status==='completed'?'Analysis completed':'Analysis '+(a.status||''))}</span>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* Cards grid */}
        {loading ? (
          <p className="text-center py-12 text-secondary-text font-body text-body-md"><Loader2 size={22} className="animate-spin inline mr-2"/>Loading your resumes…</p>
        ) : loadError ? (
          <div className="text-center py-12">
            <p className="font-body text-body-md text-on-error-container mb-3">{loadError}</p>
            <button type="button" onClick={fetchResumes} className="px-gutter-md py-2 rounded-sm bg-white-panel border border-border-ink font-label text-label-sm">Try again</button>
          </div>
        ) : filtered.length===0 ? (
          <div className="bg-white-panel border-2 border-dashed border-border-ink rounded-md p-gutter-xl text-center flex flex-col items-center gap-gutter-sm">
            <FileUp size={28} className="text-secondary-text"/>
            <p className="font-headline text-title-md text-ink-primary">{searchQuery?'No resumes match your search':'No resumes yet'}</p>
            <p className="font-body text-body-sm text-secondary-text">Upload a PDF, DOCX or TXT from the review desk to get started.</p>
            <Link href="/" className="px-gutter-md py-2 rounded-sm bg-ink-primary text-white-panel border border-border-ink font-label text-label-sm">Open review desk</Link>
          </div>
        ) : (
          <section className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-gutter-lg items-stretch">
            {filtered.map((r,cardIdx)=>{
              const vCount = r.versionCount;
              const lastAnalysis = activity.find(a => a.resumeId === r.id);
              const lastActivity = lastAnalysis
                ? (lastAnalysis.overallScore!=null ? `Analysis score ${Math.round(lastAnalysis.overallScore)}%` : (lastAnalysis.status==='completed'?'Analysis completed':'Analysis '+(lastAnalysis.status||'')))
                : `Saved ${fmtDate(r.createdAt)}`;
              return (
                <article key={r.id} className="bg-white-panel border-2 border-border-ink rounded-md offset-shadow p-gutter-lg flex flex-col justify-between gap-gutter-md">
                  <div className="flex items-start justify-between gap-gutter-sm">
                    <div className="flex items-center gap-gutter-sm min-w-0">
                      <span className={['w-10 h-10 shrink-0 rounded-sm bg-orange-accent text-ink-primary border border-border-ink flex items-center justify-center','w-10 h-10 shrink-0 rounded-sm bg-yellow-accent text-ink-primary border border-border-ink flex items-center justify-center','w-10 h-10 shrink-0 rounded-sm bg-lavender-accent text-white-panel border border-border-ink flex items-center justify-center'][cardIdx%3]}>
                        <IconFileText size={20} aria-hidden="true" />
                      </span>
                      <div className="min-w-0">
                        <h2 className="font-headline text-title-md text-ink-primary truncate">{r.fileName||r.label||'Untitled Resume'}</h2>
                        <p className="font-label text-label-sm text-secondary-text">Updated {fmtDate(r.createdAt)}</p>
                      </div>
                    </div>
                    <button type="button" aria-label="Open options and version history" onClick={()=>openVersions(r)} className="w-8 h-8 rounded-sm border border-border-ink bg-light-grey flex items-center justify-center hover:bg-yellow-container"><IconEllipsisVertical size={18} aria-hidden="true" /></button>
                  </div>
                  <div className="border-t border-b border-light-outline-variant py-gutter-sm flex flex-col gap-1">
                    <div className="flex justify-between font-label text-label-sm">
                      <span className="text-secondary-text">Current version</span>
                      <span className="text-ink-primary">v{r.version||1}{vCount!=null ? ` · ${vCount} saved version${vCount===1?'':'s'}` : ''}</span>
                    </div>
                    <div className="flex justify-between font-body text-body-sm">
                      <span className="text-secondary-text">Last activity</span>
                      <span className="text-ink-primary truncate pl-2 text-right">{lastActivity}</span>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-gutter-xs">
                    <button type="button" onClick={()=>router.push(`/?resume=${r.id}`)} className="px-gutter-md py-1.5 rounded-sm bg-ink-primary text-white-panel border border-border-ink font-label text-label-sm hover:opacity-90">Open</button>
                    <div className="flex items-center gap-gutter-xs">
                      <button type="button" onClick={()=>openVersions(r)} className="px-2.5 py-1.5 rounded-sm bg-white-panel border border-border-ink font-label text-label-sm hover:bg-light-grey">Versions</button>
                      <button type="button" onClick={()=>doExport(r.id,'pdf')} className="px-2.5 py-1.5 rounded-sm bg-white-panel border border-border-ink font-label text-label-sm hover:bg-light-grey">Export</button>
                    </div>
                  </div>
                </article>
              );
            })}
          </section>
        )}
      </main>

      {/* Version history drawer */}
      {drawer && (
        <div className="fixed inset-0 z-40 bg-ink-primary/40 flex justify-end" onClick={()=>setDrawer(null)}>
          <div role="dialog" aria-modal="true" aria-labelledby="drawer-title"
            className="w-full max-w-lg bg-white-panel border-l-2 border-border-ink p-gutter-lg flex flex-col gap-gutter-lg overflow-y-auto"
            onClick={e=>e.stopPropagation()}>
            <div className="flex items-center justify-between border-b-2 border-border-ink pb-gutter-md">
              <div>
                <span className="font-label text-label-sm uppercase text-secondary-text">Internal Version History</span>
                <h2 id="drawer-title" className="font-headline text-headline-md text-ink-primary truncate">{drawer.resume.fileName}</h2>
              </div>
              <button type="button" aria-label="Close version history" onClick={()=>setDrawer(null)} className="w-9 h-9 rounded-sm border border-border-ink bg-light-grey flex items-center justify-center"><X size={18}/></button>
            </div>
            {drawer.versions===null ? (
              <p className="font-body text-body-sm text-secondary-text"><Loader2 size={16} className="animate-spin inline mr-2"/>Loading versions…</p>
            ) : drawer.versions.length===0 ? (
              <p className="font-body text-body-sm text-secondary-text">No versions found.</p>
            ) : (
              <>
              {(() => {
                const pts = (drawer.versions||[])
                  .filter(v=>v.latestScore!=null)
                  .map(v=>({v:+v.version||0, s:Math.min(100,Math.max(0,+v.latestScore))}))
                  .sort((a,b)=>a.v-b.v);
                if(pts.length<2) return null;
                const W2=280,H2=56,P2=8,baseY=H2-P2-14;
                const xAt = i => P2 + i*(W2-2*P2)/Math.max(1,pts.length-1);
                const yAt = s => baseY - (s/100)*(H2-2*P2-14);
                const last = pts.length-1;
                const delta = pts[last].s - pts[0].s;
                return (
                  <div className="border-2 border-border-ink rounded-md p-gutter-md bg-warm-bg flex flex-col gap-gutter-xs">
                    <div className="flex items-center justify-between gap-gutter-sm">
                      <span className="font-label text-label-sm uppercase text-ink-primary">5-Axis Score Trajectory</span>
                      <span className={`font-mono text-label-sm px-2 py-0.5 rounded-sm border ${delta>=0?'text-on-success-container bg-success-container border-success':'text-on-error-container bg-error-container border-error'}`}>{delta>=0?'+':''}{Math.round(delta)} pts (v{pts[0].v} → v{pts[last].v})</span>
                    </div>
                    <svg viewBox="0 0 280 56" className="w-full h-14" role="img" aria-label={`Analysis score across versions, ${Math.round(pts[0].s)} in v${pts[0].v} to ${Math.round(pts[last].s)} in v${pts[last].v}`}>
                      <line x1="20" y1="42" x2="260" y2="42" stroke="#D4D4D0" strokeWidth="1" strokeDasharray="3 3"/>
                      <polyline points={pts.map((p,i)=>`${xAt(i).toFixed(1)},${yAt(p.s).toFixed(1)}`).join(' ')} fill="none" stroke="#181818" strokeWidth="2.5"/>
                      {pts.map((p,i)=>(<g key={i}>
                        <circle cx={xAt(i)} cy={yAt(p.s)} r={i===last?5:4} fill={i===last?'#39845B':'#F4D45E'} stroke="#181818" strokeWidth="1.5"/>
                        <text x={xAt(i)} y="54" textAnchor={i===last?'end':'middle'} fontFamily="IBM Plex Mono, monospace" fontSize="9" fontWeight={i===last?700:400} fill={i===last?'#1E5236':'#737373'}>{'v'+p.v+' · '+Math.round(p.s)}</text>
                      </g>))}
                    </svg>
                  </div>
                );
              })()}
              <ol className="flex flex-col gap-gutter-md">
                {drawer.versions.map(v=>{
                  const isCurrent = v.id===drawer.resume.id;
                  const hasPrev = drawer.versions.some(p=>+p.version===+v.version-1);
                  return (
                    <li key={v.id} className={isCurrent
                      ? 'border-2 border-border-ink rounded-md p-gutter-md bg-warm-bg flex flex-col gap-gutter-xs'
                      : 'border border-border-ink rounded-md p-gutter-md bg-white-panel flex flex-col gap-gutter-xs'}>
                      <div className="flex items-center justify-between gap-gutter-sm">
                        <span className="font-label text-label-lg text-ink-primary">v{v.version}{isCurrent && <span className="ml-2 font-label text-label-sm text-on-success-container">(Current)</span>}</span>
                        <span className="font-label text-label-sm text-secondary-text">{fmtDate(v.createdAt)}</span>
                      </div>
                      <p className="font-body text-body-sm text-secondary-text">
                        {v.latestScore!=null ? `Analysis score ${Math.round(v.latestScore)}%` : `Saved ${fmtDate(v.createdAt)}`}
                      </p>
                      <div className="flex flex-wrap gap-gutter-sm pt-1">
                        {hasPrev && (
                          <button type="button" onClick={()=>{const p=drawer.versions.find(p=>+p.version===+v.version-1);compareVersions(p,v);}} aria-expanded={!!diff} className="px-2.5 py-1 rounded-sm bg-white-panel border border-border-ink font-label text-label-sm hover:bg-yellow-container">
                            {isCurrent ? `Compare with v${+v.version-1}` : 'Compare'}
                          </button>
                        )}
                        {isCurrent ? (
                          <button type="button" onClick={()=>document.getElementById('export-format-panel')?.scrollIntoView({block:'nearest'})} className="px-2.5 py-1 rounded-sm bg-ink-primary text-white-panel border border-border-ink font-label text-label-sm">Export</button>
                        ) : (
                          <button type="button" onClick={()=>router.push(`/?resume=${v.id}`)} className="px-2.5 py-1 rounded-sm bg-ink-primary text-white-panel border border-border-ink font-label text-label-sm">Reopen</button>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ol>
              {diff && (
                <section aria-label={`Version diff ${diff.aLabel} to ${diff.bLabel}`} className="border-2 border-border-ink rounded-md p-gutter-md bg-warm-bg flex flex-col gap-gutter-sm">
                  <div className="flex items-center justify-between">
                    <span className="font-label text-label-sm uppercase text-ink-primary">Diff: {diff.aLabel} → {diff.bLabel}</span>
                    <button type="button" onClick={()=>setDiff(null)} className="font-label text-label-sm text-secondary-text underline">Hide</button>
                  </div>
                  {diff.loading ? (
                    <p className="font-body text-body-sm text-secondary-text"><Loader2 size={14} className="animate-spin inline mr-2"/>Loading versions…</p>
                  ) : !diff.removed.length && !diff.added.length ? (
                    <p className="font-body text-body-sm text-secondary-text">No text changes detected between versions.</p>
                  ) : (
                    <>
                      {diff.removed.length>0 && (
                        <div className="border border-error bg-error-container text-on-error-container rounded-sm p-gutter-sm">
                          <span className="font-label text-label-sm uppercase block mb-1">− {diff.aLabel} Removed</span>
                          {diff.removed.slice(0,6).map((l,i)=><p key={i} className="font-body text-body-sm">{l.slice(0,160)}</p>)}
                        </div>
                      )}
                      {diff.added.length>0 && (
                        <div className="border border-success bg-success-container text-on-success-container rounded-sm p-gutter-sm">
                          <span className="font-label text-label-sm uppercase block mb-1">+ {diff.bLabel} Accepted</span>
                          {diff.added.slice(0,6).map((l,i)=><p key={i} className="font-body text-body-sm">{l.slice(0,160)}</p>)}
                        </div>
                      )}
                    </>
                  )}
                </section>
              )}
              {/* Export format picker */}
              <section id="export-format-panel" className="border-2 border-border-ink rounded-md p-gutter-md bg-white-panel flex flex-col gap-gutter-sm">
                <div className="flex items-center justify-between">
                  <span className="font-label text-label-sm uppercase text-ink-primary">Export Format</span>
                  <span className="font-label text-label-sm text-on-success-container">{exportMsg}</span>
                </div>
                <div className="grid grid-cols-2 gap-gutter-sm">
                  <button type="button" onClick={()=>{setExportMsg('');doExport(drawer.resume.id,'pdf').then(()=>setExportMsg('PDF ready'));}} className="px-gutter-md py-2 rounded-sm bg-yellow-container border border-border-ink font-label text-label-sm text-on-yellow-container hover:bg-yellow-accent">Download PDF</button>
                  <button type="button" onClick={()=>{setExportMsg('');doExport(drawer.resume.id,'docx').then(()=>setExportMsg('DOCX ready'));}} className="px-gutter-md py-2 rounded-sm bg-light-grey border border-border-ink font-label text-label-sm text-ink-primary hover:bg-yellow-container">Download DOCX</button>
                </div>
              </section>
              </>
            )}
          </div>
        </div>
      )}

      {/* Mobile bottom nav */}
      <nav aria-label="Mobile navigation" className="md:hidden fixed bottom-0 inset-x-0 z-30 bg-white-panel border-t-2 border-border-ink h-16 px-gutter-lg flex items-center justify-around">
        <Link href="/" className="flex flex-col items-center gap-0.5 text-secondary-text"><IconHouse size={22} aria-hidden="true" /><span className="font-label text-label-sm">Home</span></Link>
        <span aria-current="page" className="flex flex-col items-center gap-0.5 text-ink-primary"><IconFolder size={22} aria-hidden="true" /><span className="font-label text-label-sm">My Resumes</span></span>
      </nav>
    </div>
  );
}
