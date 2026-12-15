'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { startTransition } from 'react';

import type { StudioErrorInfo } from '../studio-error';

export function StudioErrorState({
  title = 'Studio error',
  error,
  reset,
}: {
  title?: string;
  error: StudioErrorInfo;
  reset?: () => void;
}) {
  const router = useRouter();

  const handleRetry = () => {
    startTransition(() => {
      router.refresh();
      reset?.();
    });
  };

  return (
    <section aria-labelledby="studio-error-title" className="studio-page">
      <div className="studio-error-card" role="alert">
        <p className="eyebrow">IOAI Studio</p>
        <h1 id="studio-error-title">{title}</h1>
        <p className="studio-error-message">{error.message}</p>
        <dl className="studio-error-meta">
          <div>
            <dt>Error</dt>
            <dd>{error.name}</dd>
          </div>
          {error.status !== undefined && (
            <div>
              <dt>HTTP status</dt>
              <dd>{error.status}</dd>
            </div>
          )}
          {error.code && (
            <div>
              <dt>Code</dt>
              <dd><code>{error.code}</code></dd>
            </div>
          )}
          {error.requestId && (
            <div>
              <dt>Request ID</dt>
              <dd><code>{error.requestId}</code></dd>
            </div>
          )}
          {error.digest && (
            <div>
              <dt>Digest</dt>
              <dd><code>{error.digest}</code></dd>
            </div>
          )}
        </dl>
        {error.stack && (
          <details className="studio-error-details" open>
            <summary>Stack trace</summary>
            <pre className="studio-error-stack">{error.stack}</pre>
          </details>
        )}
        <div className="studio-error-actions">
          <button className="primary-action" onClick={handleRetry} type="button">
            Try again
          </button>
          <Link className="secondary-action" href="/author/problems">
            Return to author problems
          </Link>
        </div>
      </div>
    </section>
  );
}
