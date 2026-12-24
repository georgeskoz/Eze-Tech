import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import '@fontsource-variable/plus-jakarta-sans';
import './globals.css';
import { LangRoot } from '@/lib/lang';
import { Shell } from '@/lib/Shell';

export const metadata: Metadata = { title: 'Eze Tech Admin' };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <LangRoot><Shell>{children}</Shell></LangRoot>
      </body>
    </html>
  );
}
