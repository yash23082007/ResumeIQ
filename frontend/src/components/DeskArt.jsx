import Link from 'next/link';

export function Brand(){
  return <Link className="brand" href="/" aria-label="ResumeIQ home">
    <svg width="40" height="40" viewBox="0 0 44 44" aria-hidden="true">
      <rect x="6" y="7" width="25" height="32" rx="5" fill="var(--v-secondary)" transform="rotate(-11 18 23)"/>
      <rect x="12" y="4" width="26" height="33" rx="5" fill="var(--v-primary)" transform="rotate(6 25 20)"/>
      <path d="M19 12l13 1m-14 5 9 1m-8 7 4 4 9-8" stroke="white" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" fill="none"/>
    </svg>ResumeIQ</Link>
}

export function DeskArt(){
  return <svg className="deskArt" viewBox="0 0 350 246" fill="none" stroke="var(--v-ink)" strokeWidth="2.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <ellipse cx="177" cy="218" rx="117" ry="7" fill="#e1dbf3" stroke="none"/>
    <g transform="rotate(-9 160 144)">
      <path d="M64 196V73q0-10 10-10h48l17 18h110q9 0 9 10v105z" fill="var(--v-secondary)"/>
      <path d="M77 188V86q0-7 7-7h88v120" fill="#ffd3ae"/>
    </g>
    <g transform="rotate(7 173 115)">
      <rect x="102" y="26" width="145" height="178" rx="9" fill="white"/>
      <circle cx="134" cy="59" r="17" fill="#dfd5fe" strokeWidth="2"/>
      <circle cx="134" cy="54" r="5" fill="var(--v-ink)"/><path d="M124 70q10-17 20 0" fill="var(--v-ink)"/>
      <path d="M163 52h56" strokeWidth="7"/><path d="M163 65h38" strokeWidth="4" stroke="#897d73"/>
      <path d="M120 91h108m-108 12h82m-82 12h102" strokeWidth="4" stroke="#b2a89f"/>
      <path d="M208 33V18c0-13 19-13 19 0v21c0 9-12 9-12 0V23" stroke="var(--v-primary)" strokeWidth="4"/>
    </g>
    <path d="M68 111q-12-1-10 11l16 80q2 11 13 11h166q11 0 12-11l10-69q2-10-9-10H146l-15-12Z" fill="var(--v-ink)"/>
    <path d="M66 106q-12-1-10 11l16 80q2 11 13 11h166q11 0 12-11l10-69q2-10-9-10H144l-15-12Z" fill="#ffcca5"/>
    <path d="M72 190l-14-69 71 2 14 12h127l-8 62q-1 10-12 10H84q-9 0-12-17" fill="var(--v-secondary)" stroke="none"/>
    <g fill="var(--v-ink)"><ellipse cx="119" cy="159" rx="4" ry="7"/><ellipse cx="160" cy="159" rx="4" ry="7"/></g>
    <path d="M131 168q9 12 18 0"/><path d="M105 172l3-5m3 5 3-5m52 5 3-5m3 5 3-5" stroke="#ba603f" strokeWidth="2"/>
    <g transform="rotate(-4 240 140)">
      <path d="M263 159l45 44q8 10-4 18-7 5-13-1l-43-48" fill="var(--v-primary)"/>
      <path d="M267 166l-12 13m16-10-12 13"/>
      <circle cx="229" cy="137" r="48" fill="var(--v-primary)"/>
      <circle cx="229" cy="137" r="38" fill="#f6f4ff"/>
      <path d="M209 138l14 14 27-30" stroke="var(--v-primary)" strokeWidth="9"/>
      <path d="M201 128q5-14 21-19" stroke="white" strokeWidth="5"/>
    </g>
    <path d="M51 39q1 17 17 19-16 1-17 18-1-17-16-18 15-2 16-19Z" fill="#ac94ed"/>
    <path d="M304 88q1 14 14 15-13 1-14 16-1-15-14-16 13-1 14-15Z" fill="#ffc593"/>
    <path d="M282 43l12-15m-6 28 20-4m-37-16 1-11M33 151l-15-6m17 19-16 6" stroke="var(--v-primary)" strokeWidth="4"/>
  </svg>
}

export function ModeArt({index}){
  return <svg className="modeArt" viewBox="0 0 52 52" aria-hidden="true" fill="none" stroke="var(--v-ink)" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
    {index===0?<><path d="M22 4c5 15-15 16-13 31 2 17 32 17 34-3 1-7-2-12-7-16 1 4-1 7-3 8C35 14 28 7 22 4Z" fill="#ff966d"/><path d="M26 26c2 7-8 8-7 15s14 8 15 0c1-5-3-10-8-15Z" fill="#ffdd9b"/></>:
    index===1?<><path d="M6 45l4-15L35 5q2-2 5 0l7 7q2 2 0 5L22 42Z" fill="#ffdb9f"/><path d="M10 30L34 6l12 12-24 24Z" fill="#bdaafa"/><path d="M16 36l19-19m-6-6 12 12M9 37l6 6-9 2Z"/><path d="M35 5q3-3 6 0l6 6q3 3 0 6l-3 3-12-12Z" fill="#ffad93"/><path d="M30 44h16"/></>:
    <><path d="M22 22h21q5 0 5 5v10q0 5-5 5v6l-9-6H22q-4 0-4-5V27q0-5 4-5Z" fill="#fee1c2"/><path d="M10 7h23q6 0 6 6v13q0 6-6 6H19L9 40v-8q-6 0-6-6V13q0-6 7-6Z" fill="#a5dfc4"/><path d="M13 19h.2m8 0h.2m8 0h.2" strokeWidth="4"/></>}
  </svg>
}
