import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import './globals.css';
import { AppShell } from '../components/app-shell';
export const metadata: Metadata = { title: 'Redline', description: 'Precise feedback and approval for design studios.' };
export default function RootLayout({ children }: { children: ReactNode }) {
  return <html lang="en"><body><AppShell>{children}</AppShell></body></html>;
}
