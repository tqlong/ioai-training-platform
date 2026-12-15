import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '@ioai/api-client';
import AuthorProblemNotFound from '../app/author/problems/[id]/not-found';
import EditProblemPage from '../app/author/problems/[id]/page';
import PreviewProblemPage from '../app/author/problems/[id]/preview/page';
import { studioApi } from '../src/api';

const { notFoundMock, refreshMock } = vi.hoisted(() => ({
  notFoundMock: vi.fn(() => {
    throw new Error('NEXT_NOT_FOUND');
  }),
  refreshMock: vi.fn(),
}));

vi.mock('next/navigation', () => ({
  notFound: notFoundMock,
  useRouter: () => ({ refresh: refreshMock }),
}));

vi.mock('../src/api', () => ({
  studioApi: {
    getAuthorDraft: vi.fn(),
    getAuthorRevision: vi.fn(),
  },
}));

vi.mock('../src/components/draft-editor', () => ({
  DraftEditor: ({ initialDraft }: { initialDraft: { problem_id: string; revision_id: string } }) => (
    <div data-testid="draft-editor">
      Editor for {initialDraft.problem_id} (rev: {initialDraft.revision_id})
    </div>
  ),
}));

vi.mock('../src/components/learner-preview', () => ({
  LearnerPreview: ({ initialDraft }: { initialDraft: { problem_id: string; revision_id: string } }) => (
    <div data-testid="learner-preview">
      Preview for {initialDraft.problem_id} (rev: {initialDraft.revision_id})
    </div>
  ),
}));

describe('EditProblemPage route handler', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('loads problem draft by problem_id when no revision searchParam is provided', async () => {
    vi.mocked(studioApi.getAuthorDraft).mockResolvedValueOnce({
      problem_id: 'prob-123',
      revision_id: 'rev-latest',
      version: 2,
      editorial_status: 'DRAFT',
      slug: null,
      content: null,
      metadata: null,
      response: null,
      scoring: null,
    });

    const jsx = await EditProblemPage({ params: { id: 'prob-123' } });
    render(jsx);

    expect(studioApi.getAuthorDraft).toHaveBeenCalledWith('prob-123');
    expect(screen.getByText('Editor for prob-123 (rev: rev-latest)')).toBeTruthy();
  });

  it('loads specific revision snapshot when searchParams.revision is provided', async () => {
    vi.mocked(studioApi.getAuthorRevision).mockResolvedValueOnce({
      problem_id: 'prob-123',
      revision_id: 'rev-snapshot-1',
      version: 1,
      editorial_status: 'PUBLISHED',
      slug: null,
      content: null,
      metadata: null,
      response: null,
      scoring: null,
    });

    const jsx = await EditProblemPage({
      params: { id: 'prob-123' },
      searchParams: { revision: 'rev-snapshot-1' },
    });
    render(jsx);

    expect(studioApi.getAuthorRevision).toHaveBeenCalledWith('rev-snapshot-1');
    expect(screen.getByText('Editor for prob-123 (rev: rev-snapshot-1)')).toBeTruthy();
  });

  it('calls notFound when the draft does not exist (404)', async () => {
    vi.mocked(studioApi.getAuthorDraft).mockRejectedValueOnce(
      new ApiError('DRAFT_NOT_FOUND', 'Draft not found.', 404),
    );

    await expect(EditProblemPage({ params: { id: 'missing-prob' } })).rejects.toThrow('NEXT_NOT_FOUND');
    expect(notFoundMock).toHaveBeenCalledTimes(1);
  });

  it('calls notFound when the requested revision does not exist (404)', async () => {
    vi.mocked(studioApi.getAuthorRevision).mockRejectedValueOnce(
      new ApiError('DRAFT_NOT_FOUND', 'Revision not found.', 404),
    );

    await expect(
      EditProblemPage({
        params: { id: 'prob-123' },
        searchParams: { revision: 'missing-rev' },
      }),
    ).rejects.toThrow('NEXT_NOT_FOUND');
    expect(notFoundMock).toHaveBeenCalledTimes(1);
  });

  it('calls notFound when the requested revision belongs to a different problem', async () => {
    vi.mocked(studioApi.getAuthorRevision).mockResolvedValueOnce({
      problem_id: 'other-prob',
      revision_id: 'rev-snapshot-1',
      version: 1,
      editorial_status: 'PUBLISHED',
      slug: null,
      content: null,
      metadata: null,
      response: null,
      scoring: null,
    });

    await expect(
      EditProblemPage({
        params: { id: 'prob-123' },
        searchParams: { revision: 'rev-snapshot-1' },
      }),
    ).rejects.toThrow('NEXT_NOT_FOUND');
    expect(notFoundMock).toHaveBeenCalledTimes(1);
  });

  it('renders full error details when the API returns a non-404 error', async () => {
    vi.mocked(studioApi.getAuthorDraft).mockRejectedValueOnce(
      new ApiError('INTERNAL_ERROR', 'Database unavailable.', 500, 'req-500'),
    );

    const jsx = await EditProblemPage({ params: { id: 'prob-123' } });
    render(jsx);

    expect(notFoundMock).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toBeTruthy();
    expect(screen.getByText('Database unavailable.')).toBeTruthy();
    expect(screen.getByText('500')).toBeTruthy();
    expect(screen.getByText('INTERNAL_ERROR')).toBeTruthy();
    expect(screen.getByText('req-500')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
  });

  it('includes error cause details when a network fetch fails', async () => {
    vi.mocked(studioApi.getAuthorDraft).mockRejectedValueOnce(
      new TypeError('fetch failed', {
        cause: new Error('connect ECONNREFUSED 127.0.0.1:8000'),
      }),
    );

    const jsx = await EditProblemPage({ params: { id: 'prob-123' } });
    render(jsx);

    expect(notFoundMock).not.toHaveBeenCalled();
    expect(screen.getByText(/fetch failed: connect ECONNREFUSED 127\.0\.0\.1:8000/)).toBeTruthy();
  });

  it('calls notFound on preview page when the draft does not exist (404)', async () => {
    vi.mocked(studioApi.getAuthorDraft).mockRejectedValueOnce(
      new ApiError('DRAFT_NOT_FOUND', 'Draft not found.', 404),
    );

    await expect(PreviewProblemPage({ params: { id: 'missing-prob' } })).rejects.toThrow('NEXT_NOT_FOUND');
    expect(notFoundMock).toHaveBeenCalledTimes(1);
  });

  it('renders full error details on preview page for non-404 errors', async () => {
    vi.mocked(studioApi.getAuthorDraft).mockRejectedValueOnce(
      new ApiError('BAD_GATEWAY', 'Upstream API failed.', 502, 'req-502'),
    );

    const jsx = await PreviewProblemPage({ params: { id: 'prob-123' } });
    render(jsx);

    expect(notFoundMock).not.toHaveBeenCalled();
    expect(screen.getByText('Upstream API failed.')).toBeTruthy();
    expect(screen.getByText('502')).toBeTruthy();
    expect(screen.getByText('BAD_GATEWAY')).toBeTruthy();
    expect(screen.getByText('req-502')).toBeTruthy();
  });

  it('renders an accessible not-found page with a link back to author problems', () => {
    render(<AuthorProblemNotFound />);

    expect(screen.getByRole('heading', { level: 1, name: 'Problem or revision not found' })).toBeTruthy();
    const backLink = screen.getByRole('link', { name: 'Return to author problems' });
    expect(backLink.getAttribute('href')).toBe('/author/problems');
  });
});
