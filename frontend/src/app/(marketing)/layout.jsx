'use client';
import { usePathname } from 'next/navigation';
import Navbar from '@/components/Navbar';
import Footer from '@/components/Footer';

export default function MarketingLayout({children}) {
  const path = usePathname();
  if (path === '/' || path === '/privacy' || path === '/terms' || /^\/(roast|improve|interview)\//.test(path)) return children;
  return <><Navbar /><main>{children}</main><Footer /></>;
}
