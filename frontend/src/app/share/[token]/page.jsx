'use client';
import { use, useEffect, useState } from 'react';
import api from '@/services/api';
import {Brand} from '@/components/DeskArt';

export default function Shared({params}){
  const {token}=use(params);
  const [review,set]=useState();
  useEffect(()=>{
    api.get('/public/review/'+encodeURIComponent(token)).then(({data})=>set(data.data)).catch(()=>set(null));
  },[token]);
  return <div className="desk"><main className="reading">
    <Brand/>
    {review?<><h1>{review.resume.fileName}</h1>
      <p>Read-only review · Expires {new Date(review.expiresAt).toLocaleString()}</p>
      <pre>{review.resume.rawText}</pre></>:<p role="status">{review===null?'This review is unavailable or has expired.':'Loading review…'}</p>}
  </main></div>
}
