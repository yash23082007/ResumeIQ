'use client';
import { usePathname } from 'next/navigation';
import Navbar from '@/components/Navbar';
import Footer from '@/components/Footer';

export default function MarketingLayout({children}) {
  const path = usePathname();
  if (path === '/' || path === '/privacy') return children;
  return <><Navbar /><main>{children}</main><Footer /></>;
}
