import type { Viewport } from 'next';
import type { ReactNode } from 'react';
import { LearnHeader } from '../src/components/learn-header';
import './globals.css';

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  interactiveWidget: 'resizes-content',
};

export const metadata = {
  title: 'IOAI Learn',
  description: 'Explore published IOAI training problems.',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <a href="#main-content" className="skip-link">
          Skip to main content
        </a>
        <LearnHeader />
        <main id="main-content">{children}</main>
      </body>
    </html>
  );
}
