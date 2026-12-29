'use client';

import Link from 'next/link';
import {useEffect, useState} from 'react';
import api, {getApiErrorMessage} from '@/services/api';

export default function Reset() {
  const [token, setToken]=useState(null);
  const [busy, setBusy]=useState(false);
  const [message, setMessage]=useState('');
  const [error, setError]=useState('');
  useEffect(()=>{
    const fragment=window.location.hash.slice(1);
    const timer=window.setTimeout(()=>{
      if(fragment) window.history.replaceState(null,'','/auth/reset');
      setToken(fragment);
    },0);
    return ()=>window.clearTimeout(timer);
  },[]);
  async function submit(event){
    event.preventDefault();
    const value=new FormData(event.currentTarget).get('value');
    setBusy(true);
    setError('');
    try{
      const {data}=token ? await api.post('/auth/reset',{token,password:value})
        : await api.post('/auth/forgot',{email:value.trim()});
      setMessage(data.message);
    }catch(e){setError(getApiErrorMessage(e));}
    finally{setBusy(false);}
  }
  return <main className="min-h-screen grid place-items-center p-4 bg-warm-bg">
    <section className="w-full max-w-md bg-white-panel rounded-lg border-2 border-border-ink offset-shadow p-6 grid gap-5">
      <Link href="/" className="font-headline">ResumeIQ</Link>
      <h1 className="font-display text-headline-lg">{token?'Choose a new password':'Reset your password'}</h1>
      {message ? <p role="status">{message}</p> : token!==null && <form onSubmit={submit} className="grid gap-4">
        <label className="grid gap-2">{token?'New password (at least 8 characters)':'Account email'}
          <input name="value" type={token?'password':'email'} autoComplete={token?'new-password':'email'}
            required minLength={token?8:undefined} className="rounded-sm border-2 border-border-ink bg-warm-bg p-2"/>
        </label>
        <button className="rounded-sm bg-ink-primary text-white-panel p-3" disabled={busy}>{busy?'Please wait…':token?'Update password':'Email me a reset link'}</button>
      </form>}
      {error && <p role="alert">{error}</p>}
      <Link href="/auth" className="underline">Back to sign in</Link>
    </section>
  </main>;
}
