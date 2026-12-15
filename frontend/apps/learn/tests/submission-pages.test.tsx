import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockPathname = vi.fn(() => '/problems');
vi.mock('next/navigation', () => ({
  usePathname: () => mockPathname(),
}));

import RootLayout from '../app/layout';
import { learnApi } from '../src/api';
import { LearnHeader } from '../src/components/learn-header';
import { SubmissionHistory } from '../src/components/submission-history';
import { SubmissionResult } from '../src/components/submission-result';
import { recordSubmission } from '../src/submission-history';

describe('IOAI Learn submissions navigation and UI', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
    mockPathname.mockReturnValue('/problems');
  });

  it('includes My submissions link in primary navigation and marks active route', () => {
    mockPathname.mockReturnValue('/submissions');
    render(
      <RootLayout>
        <div>Child</div>
      </RootLayout>,
    );

    const nav = screen.getByRole('navigation', { name: 'Primary' });
    expect(nav.querySelector('a[href="/"]')).toBeNull();
    expect(screen.getByRole('link', { name: 'IOAI Learn' })).toHaveAttribute('href', '/problems');
    expect(screen.getByRole('link', { name: 'Problems' })).toHaveAttribute('href', '/problems');
    const submissionsLink = screen.getByRole('link', { name: 'My submissions' });
    expect(submissionsLink).toHaveAttribute('href', '/submissions');
    expect(submissionsLink).toHaveAttribute('aria-current', 'page');
  });

  it('marks Problems as active route on /problems', () => {
    mockPathname.mockReturnValue('/problems');
    render(<LearnHeader />);
    expect(screen.getByRole('link', { name: 'Problems' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: 'My submissions' })).not.toHaveAttribute('aria-current');
  });

  it('renders empty state and populated cards in SubmissionHistory without nested main', () => {
    const { container, unmount } = render(<SubmissionHistory />);
    expect(container.querySelector('main')).toBeNull();
    expect(screen.getByRole('heading', { name: 'My submissions' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Browse problems' })).toHaveAttribute('href', '/problems');
    unmount();

    recordSubmission(
      {
        attempt_id: 'attempt-1',
        receipt: 'receipt-1',
        result_url: '/submissions/attempt-1',
        submitted_at: '2026-12-15T04:00:00Z',
        outcome: 'PENDING_ASSESSMENT',
        message: 'Pending',
      },
      { receipt: 'private-1', slug: 'dot-product', title: 'Vector Dot Product' },
    );

    render(<SubmissionHistory />);
    expect(screen.getByRole('link', { name: 'Vector Dot Product' })).toHaveAttribute('href', '/submissions/attempt-1');
    expect(screen.getByText('Pending assessment')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open problem' })).toHaveAttribute('href', '/problems/dot-product');
  });

  it('renders structured rubric and feedback in SubmissionResult without nested main', async () => {
    recordSubmission(
      {
        attempt_id: 'attempt-2',
        receipt: 'receipt-2',
        result_url: '/submissions/attempt-2',
        submitted_at: '2026-12-15T04:00:00Z',
        outcome: 'ACCEPTED_RESULT',
        message: 'Done',
      },
      { receipt: 'private-2', slug: 'dot-product', title: 'Vector Dot Product' },
    );

    vi.spyOn(learnApi, 'getPublicSubmission').mockResolvedValue({
      attempt_id: 'attempt-2',
      outcome: 'ACCEPTED_RESULT',
      passed: true,
      score: '1.0',
      submitted_response: { answer: '42' },
      criteria: [
        {
          component_index: 0,
          criterion_id: 'correctness',
          title: { en: 'Correctness' },
          level_id: 'complete',
          level_label: { en: 'Complete' },
          points: '1.0',
          maximum_points: '1.0',
          feedback: 'Well reasoned.',
        },
      ],
      overall_feedback: 'Great work!',
    } as never);

    const { container } = render(<SubmissionResult attemptId="attempt-2" />);
    expect(container.querySelector('main')).toBeNull();
    expect(await screen.findByText('Passed')).toBeInTheDocument();
    expect(screen.getByText('Score: 1.0')).toBeInTheDocument();
    expect(screen.getByText('Correctness')).toBeInTheDocument();
    expect(screen.getByText('Well reasoned.')).toBeInTheDocument();
    expect(screen.getByText('Great work!')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open problem' })).toHaveAttribute('href', '/problems/dot-product');
  });
});
