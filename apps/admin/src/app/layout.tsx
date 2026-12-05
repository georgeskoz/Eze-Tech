import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import './globals.css';
import { LangRoot } from '@/lib/lang';

export const metadata: Metadata = { title: 'Eze Tech Admin' };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <LangRoot>{children}</LangRoot>
      </body>
    </html>
  );
}
