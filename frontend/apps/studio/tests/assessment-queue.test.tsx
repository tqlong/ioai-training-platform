import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { vi } from 'vitest';

import { studioApi } from '../src/api';
import { AssessmentForm, AssessmentQueue } from '../src/components/assessment-queue';

describe('manual assessment queue', () => {
  it('defaults to pending and applies status and problem filters', async () => {
    const list = vi.spyOn(studioApi, 'listAuthorAssessments').mockResolvedValue({
      items: [{
        attempt_id: 'attempt-1', slug: 'precision', title: { en: 'Precision' },
        status: 'PENDING', submitted_at: '2026-08-11T00:00:00Z', score: null,
      }],
      total: 1,
      next_offset: null,
    });

    render(<AssessmentQueue />);

    expect(await screen.findByRole('link', { name: 'Precision' })).toBeTruthy();
    expect(list).toHaveBeenCalledWith({ status: 'PENDING', problem: undefined, limit: 25, offset: 0 });
    fireEvent.change(screen.getByRole('combobox', { name: 'Status' }), {
      target: { value: 'ASSESSED' },
    });
    fireEvent.change(screen.getByRole('textbox', { name: 'Problem slug' }), {
      target: { value: 'precision' },
    });
    await waitFor(() => expect(list).toHaveBeenLastCalledWith({
      status: 'ASSESSED', problem: 'precision', limit: 25, offset: 0,
    }));
  });

  it('wraps the queue table and renders mobile column labels', async () => {
    vi.spyOn(studioApi, 'listAuthorAssessments').mockResolvedValue({
      items: [{
        attempt_id: 'attempt-1', slug: 'precision', title: { en: 'Precision' },
        status: 'PENDING', submitted_at: '2026-08-11T00:00:00Z', score: null,
      }],
      total: 1,
      next_offset: null,
    });

    const { container } = render(<AssessmentQueue />);
    await screen.findByRole('link', { name: 'Precision' });

    const wrap = container.querySelector('.assessment-table-wrap');
    expect(wrap).toBeTruthy();
    expect(wrap?.querySelector('table')).toBeTruthy();
    const colLabels = Array.from(container.querySelectorAll('.card-col-label')).map((el) => el.textContent);
    expect(colLabels).toEqual(['Problem', 'Status', 'Submitted', 'Score']);
  });

  it('renders centered AssessmentForm layout classes and inline radio option wrappers', async () => {
    vi.spyOn(studioApi, 'getAuthorAssessment').mockResolvedValue({
      attempt_id: 'attempt-1',
      slug: 'code-fn',
      title: { en: 'Code Function' },
      status: 'ASSESSED',
      submitted_at: '2026-08-11T00:00:00Z',
      submitted_response: { type: 'CODE_FUNCTION', code: 'def solve(x):\n    pass' },
      scoring: {
        components: [{
          method: 'RUBRIC_HUMAN',
          configuration: {
            criteria: [{
              id: 'correctness',
              title: { en: 'Correctness' },
              levels: [
                { id: 'not-yet', label: { en: 'Not yet' }, points: 0 },
                { id: 'complete', label: { en: 'Complete' }, points: 1 },
              ],
            }],
          },
        }],
      },
      latest_decision: { decision_id: 'dec-2', version: 2, result: { score: '0.0' }, correction_reason: 'fds' },
      decision_history: [
        { decision_id: 'dec-1', version: 1, result: { score: '1.0' }, correction_reason: null },
        { decision_id: 'dec-2', version: 2, result: { score: '0.0' }, correction_reason: 'fds' },
      ],
    } as never);

    const { container } = render(<AssessmentForm attemptId="attempt-1" />);
    await screen.findByRole('heading', { name: 'Code Function' });

    expect(container.querySelector('.assessment-detail-page')).toBeTruthy();
    expect(container.querySelector('.assessment-answer-pre')).toBeTruthy();
    expect(container.querySelectorAll('.assessment-radio-option')).toHaveLength(2);
    expect(screen.getByRole('link', { name: '← Assessment queue' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Published rubric' })).toBeTruthy();
    expect(screen.getByText('Not yet — 0 points')).toBeTruthy();
    expect(screen.getByText('Complete — 1 points')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Save correction' })).toBeTruthy();
  });

  it('paginates across multiple pages and resets to page 1 when filters or page size change', async () => {
    const list = vi.spyOn(studioApi, 'listAuthorAssessments').mockImplementation(async (query = {}) => {
      const offset = query.offset ?? 0;
      const limit = query.limit ?? 25;
      if (offset === 0) {
        return {
          items: Array.from({ length: Math.min(limit, 25) }, (_, index) => ({
            attempt_id: `attempt-${index + 1}`,
            slug: `problem-${index + 1}`,
            title: { en: `Problem ${index + 1}` },
            status: 'PENDING',
            submitted_at: '2026-08-11T00:00:00Z',
            score: null,
          })),
          total: 52,
          next_offset: limit,
        };
      }
      return {
        items: [{
          attempt_id: 'attempt-26',
          slug: 'problem-26',
          title: { en: 'Problem 26' },
          status: 'PENDING',
          submitted_at: '2026-08-11T00:00:00Z',
          score: null,
        }],
        total: 52,
        next_offset: 50,
      };
    });

    render(<AssessmentQueue />);

    expect(await screen.findByRole('link', { name: 'Problem 1' })).toBeTruthy();
    expect(screen.getByText('Showing 1–25 of 52 assessments')).toBeTruthy();
    expect(screen.getByText('Page 1 of 3')).toBeTruthy();
    const prevBtn = screen.getByRole('button', { name: 'Previous' }) as HTMLButtonElement;
    const nextBtn = screen.getByRole('button', { name: 'Next' }) as HTMLButtonElement;
    expect(prevBtn.disabled).toBe(true);
    expect(nextBtn.disabled).toBe(false);

    fireEvent.click(nextBtn);
    expect(await screen.findByRole('link', { name: 'Problem 26' })).toBeTruthy();
    expect(list).toHaveBeenLastCalledWith({
      status: 'PENDING',
      problem: undefined,
      limit: 25,
      offset: 25,
    });
    expect(screen.getByText('Page 2 of 3')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Previous' }));
    await waitFor(() => expect(list).toHaveBeenLastCalledWith({
      status: 'PENDING',
      problem: undefined,
      limit: 25,
      offset: 0,
    }));

    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    await waitFor(() => expect(list).toHaveBeenLastCalledWith({
      status: 'PENDING',
      problem: undefined,
      limit: 25,
      offset: 25,
    }));

    fireEvent.change(screen.getByRole('combobox', { name: 'Status' }), {
      target: { value: 'ALL' },
    });
    await waitFor(() => expect(list).toHaveBeenLastCalledWith({
      status: 'ALL',
      problem: undefined,
      limit: 25,
      offset: 0,
    }));

    fireEvent.change(screen.getByRole('combobox', { name: 'Per page' }), {
      target: { value: '50' },
    });
    await waitFor(() => expect(list).toHaveBeenLastCalledWith({
      status: 'ALL',
      problem: undefined,
      limit: 50,
      offset: 0,
    }));
  });
});
