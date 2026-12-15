'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

export function LearnHeader() {
  const pathname = usePathname();
  const isProblemsActive = Boolean(pathname?.startsWith('/problems'));
  const isSubmissionsActive = Boolean(pathname?.startsWith('/submissions'));

  return (
    <header className="learn-header">
      <nav aria-label="Primary" className="learn-nav">
        <Link className="learn-brand" href="/problems">
          IOAI Learn
        </Link>
        <div className="learn-nav-links">
          <Link
            aria-current={isProblemsActive ? 'page' : undefined}
            className={`learn-nav-link${isProblemsActive ? ' active' : ''}`}
            href="/problems"
          >
            Problems
          </Link>
          <span aria-hidden="true" className="learn-nav-divider">
            •
          </span>
          <Link
            aria-current={isSubmissionsActive ? 'page' : undefined}
            className={`learn-nav-link${isSubmissionsActive ? ' active' : ''}`}
            href="/submissions"
          >
            My submissions
          </Link>
        </div>
      </nav>
    </header>
  );
}
