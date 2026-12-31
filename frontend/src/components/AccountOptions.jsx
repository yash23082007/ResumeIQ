'use client';

import Link from 'next/link';
import {useEffect, useState} from 'react';
import api from '@/services/api';

const names = {github:'GitHub', google:'Google'};

export default function AccountOptions({signup=false}) {
  const [options, setOptions] = useState({});
  const [issue, setIssue] = useState('');
  useEffect(()=>{
    const controller = new AbortController();
    api.get('/auth/options',{signal:controller.signal}).then(({data})=>{
      setOptions(data);
      setIssue(new URLSearchParams(window.location.search).get('issue'));
    }).catch(()=>{ /* Email login remains available on older servers. */ });
    return ()=>controller.abort();
  },[]);
  return <>
    {issue && <p role="alert" className="text-on-error-container text-body-sm">
      {issue==='existing'?'This email already has an account. Use the original sign-in method.':'Provider sign-in did not finish. Try again or use email.'}
    </p>}
    {!signup && <Link className="text-center underline font-label text-label-sm" href="/auth/reset">Forgot password?</Link>}
    {!signup&&options.recovery===false&&<p className="text-body-sm text-center">Email reset is currently unavailable.</p>}
    {options.providers?.map(provider=>names[provider] && (
      <a key={provider} className="py-2 rounded-sm border border-border-ink hover:bg-light-grey text-center font-label text-label-sm" href={'/api/v1/auth/oauth/'+provider}>
        Continue with {names[provider]}
      </a>
    ))}
  </>;
}
