'use client';

import { usePathname } from 'next/navigation';
import AppShell from '../../components/AppShell';

export default function StudentLayout({ children }) {
  const pathname = usePathname();
  if (pathname === '/student/direct-questions/attempt') {
    return <main className="min-h-dvh">{children}</main>;
  }
  return <AppShell role="student">{children}</AppShell>;
}
