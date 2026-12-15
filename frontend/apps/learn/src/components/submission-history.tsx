'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';

import { readSubmissionHistory, type LocalSubmission } from '../submission-history';

const formatSubmissionStatus = (item: LocalSubmission) => {
  if (item.status === 'PENDING_ASSESSMENT') return { label: 'Pending assessment', tone: 'pending' };
  if (item.passed === true) return { label: 'Passed', tone: 'passed' };
  return { label: 'Assessed', tone: 'assessed' };
};

export function SubmissionHistory() {
  const [items, setItems] = useState<LocalSubmission[]>([]);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setItems(readSubmissionHistory());
    setMounted(true);
  }, []);

  return (
    <section aria-labelledby="submissions-heading" className="submission-page">
      <div className="submission-header">
        <Link className="submission-back-link" href="/problems">
          ← Problems
        </Link>
        <div>
          <p className="eyebrow">IOAI Learn</p>
          <h1 id="submissions-heading">My submissions</h1>
          <p className="submission-subtitle">
            Stored privately on this device. Clearing browser data removes these links.
          </p>
        </div>
      </div>

      {!mounted ? (
        <div className="submission-empty-card" role="status">
          <p>Loading local submission history…</p>
        </div>
      ) : items.length === 0 ? (
        <div className="submission-empty-card">
          <h2>No submissions yet</h2>
          <p>No submissions are stored on this device yet. Open a problem and submit an answer to see your private result links here.</p>
          <Link className="submission-primary-link" href="/problems">
            Browse problems
          </Link>
        </div>
      ) : (
        <ul className="submission-list">
          {items.map((item) => {
            const status = formatSubmissionStatus(item);
            return (
              <li className="submission-card" key={item.attemptId}>
                <div className="submission-card-top">
                  <Link
                    className="submission-card-title"
                    href={`/submissions/${encodeURIComponent(item.attemptId)}`}
                  >
                    {item.title}
                  </Link>
                  <span className="submission-status" data-status={status.tone}>
                    {status.label}
                  </span>
                </div>
                <div className="submission-card-meta">
                  <time dateTime={item.submittedAt}>
                    Submitted {new Date(item.submittedAt).toLocaleString()}
                  </time>
                  <div className="submission-card-actions">
                    <Link
                      className="submission-secondary-link"
                      href={`/submissions/${encodeURIComponent(item.attemptId)}`}
                    >
                      View result
                    </Link>
                    {item.slug ? (
                      <Link
                        className="submission-secondary-link"
                        href={`/problems/${encodeURIComponent(item.slug)}`}
                      >
                        Open problem
                      </Link>
                    ) : null}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
