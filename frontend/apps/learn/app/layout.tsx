import type { Viewport } from 'next';
import type { ReactNode } from 'react';
import Link from 'next/link';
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
        <header>
          <nav aria-label="Primary">
            <Link href="/problems">IOAI Learn</Link>
            <span>•</span>
            <Link href="/">Home</Link>
          </nav>
        </header>
        <main id="main-content">{children}</main>
      </body>
    </html>
  );
}
