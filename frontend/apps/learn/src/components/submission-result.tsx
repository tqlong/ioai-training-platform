'use client';

import type { PublicSubmissionResult } from '@ioai/api-client';
import Link from 'next/link';
import { useEffect, useState } from 'react';

import { learnApi } from '../api';
import { browserProgressAdapter } from '../learner-progress';
import { readSubmissionHistory, updateSubmissionStatus } from '../submission-history';

export function SubmissionResult({ attemptId }: { attemptId: string }) {
  const [result, setResult] = useState<PublicSubmissionResult>();
  const [problemSlug, setProblemSlug] = useState<string>('');
  const [problemTitle, setProblemTitle] = useState<string>('');
  const [missing, setMissing] = useState(false);

  useEffect(() => {
    const local = readSubmissionHistory().find((item) => item.attemptId === attemptId);
    if (!local) {
      setMissing(true);
      return;
    }
    setProblemSlug(local.slug);
    setProblemTitle(local.title);
    void learnApi
      .getPublicSubmission(attemptId, local.receipt)
      .then((value) => {
        setResult(value);
        updateSubmissionStatus(attemptId, value.outcome, value.passed ?? undefined);
        const hasPassedAttempt = readSubmissionHistory().some(
          (item) => item.slug === local.slug && item.passed,
        );
        browserProgressAdapter()?.reconcile({
          slug: local.slug,
          title: local.title,
          status: hasPassedAttempt ? 'COMPLETED' : 'ATTEMPTED',
        });
      })
      .catch(() => setMissing(true));
  }, [attemptId]);

  if (missing) {
    return (
      <section aria-labelledby="submission-unavailable-heading" className="submission-page">
        <div className="submission-nav-row">
          <Link className="submission-back-link" href="/submissions">
            ← My submissions
          </Link>
        </div>
        <div className="submission-empty-card">
          <h1 id="submission-unavailable-heading">Submission unavailable</h1>
          <p>
            This device does not have the private receipt, or the submission no longer exists.
          </p>
          <Link className="submission-primary-link" href="/problems">
            Browse problems
          </Link>
        </div>
      </section>
    );
  }

  if (!result) {
    return (
      <section aria-labelledby="submission-loading-heading" className="submission-page">
        <div className="submission-nav-row">
          <Link className="submission-back-link" href="/submissions">
            ← My submissions
          </Link>
        </div>
        <div className="submission-empty-card">
          <h1 id="submission-loading-heading">Submission result</h1>
          <p role="status">Loading submission…</p>
        </div>
      </section>
    );
  }

  const outcomeTone =
    result.outcome === 'PENDING_ASSESSMENT'
      ? 'pending'
      : result.passed
        ? 'passed'
        : 'assessed';
  const outcomeLabel =
    result.outcome === 'PENDING_ASSESSMENT'
      ? 'Pending assessment'
      : result.passed
        ? 'Passed'
        : 'Assessed — not yet passed';

  return (
    <section aria-labelledby="submission-result-heading" className="submission-page">
      <div className="submission-nav-row">
        <Link className="submission-back-link" href="/submissions">
          ← My submissions
        </Link>
        {problemSlug ? (
          <Link
            className="submission-secondary-link"
            href={`/problems/${encodeURIComponent(problemSlug)}`}
          >
            Open problem
          </Link>
        ) : null}
      </div>

      <div className="submission-result-header">
        <div>
          <p className="eyebrow">Submission record</p>
          <h1 id="submission-result-heading">{problemTitle || 'Submission result'}</h1>
        </div>
        <div className="submission-result-badges">
          <span className="submission-status" data-status={outcomeTone}>
            {outcomeLabel}
          </span>
          {result.score ? (
            <span className="submission-score-pill">Score: {result.score}</span>
          ) : null}
        </div>
      </div>

      {result.submitted_response ? (
        <section aria-labelledby="submitted-answer-heading" className="submission-result-card">
          <h2 id="submitted-answer-heading">Your answer</h2>
          <pre className="submission-answer-pre">
            {JSON.stringify(result.submitted_response, null, 2)}
          </pre>
        </section>
      ) : null}

      {result.criteria?.length ? (
        <section aria-labelledby="rubric-result-heading" className="submission-result-card">
          <h2 id="rubric-result-heading">Rubric result</h2>
          <ul className="rubric-result-list">
            {result.criteria.map((item) => (
              <li
                className="rubric-result-item"
                key={`${item.component_index}-${item.criterion_id}`}
              >
                <div className="rubric-result-top">
                  <strong>{String(item.title?.en ?? item.criterion_id)}</strong>
                  <span className="rubric-points">
                    {String(item.level_label?.en ?? item.level_id)} — {item.points}/{item.maximum_points}
                  </span>
                </div>
                {item.feedback ? <p className="rubric-feedback">{item.feedback}</p> : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {result.overall_feedback ? (
        <section aria-labelledby="reviewer-feedback-heading" className="submission-result-card submission-feedback-card">
          <h2 id="reviewer-feedback-heading">Reviewer feedback</h2>
          <p>{result.overall_feedback}</p>
        </section>
      ) : null}
    </section>
  );
}
