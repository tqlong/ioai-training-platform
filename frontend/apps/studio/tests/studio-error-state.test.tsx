import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '@ioai/api-client';
import ErrorBoundary from '../app/error';
import AuthorProblemsPage from '../app/author/problems/page';
import { studioApi } from '../src/api';

const { refreshMock } = vi.hoisted(() => ({
  refreshMock: vi.fn(),
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: refreshMock }),
}));

vi.mock('../src/api', () => ({
  studioApi: {
    listAuthorDrafts: vi.fn(),
  },
}));

vi.mock('../src/components/author-problems-view', () => ({
  AuthorProblemsView: () => <div data-testid="author-problems-view" />,
}));

describe('Studio ErrorBoundary and AuthorProblemsPage error handling', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('displays actual error details, digest, stack, and retry control in ErrorBoundary', () => {
    const reset = vi.fn();
    const error = Object.assign(new Error('Unexpected render failure in editor'), {
      digest: 'digest-xyz-789',
      stack: 'Error: Unexpected render failure in editor\n    at DraftEditor (draft-editor.tsx:10:5)',
    });

    render(<ErrorBoundary error={error} reset={reset} />);

    expect(screen.queryByText('Studio is temporarily unavailable.')).toBeNull();
    expect(screen.getByRole('alert')).toBeTruthy();
    expect(screen.getByText('Unexpected render failure in editor')).toBeTruthy();
    expect(screen.getByText(/digest-xyz-789/)).toBeTruthy();
    expect(screen.getByText(/draft-editor\.tsx:10:5/)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Return to author problems' }).getAttribute('href')).toBe('/author/problems');

    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(refreshMock).toHaveBeenCalledTimes(1);
    expect(reset).toHaveBeenCalledTimes(1);
  });

  it('displays ApiError metadata in ErrorBoundary when thrown client-side', () => {
    const apiError = new ApiError('CONFLICT', 'Version mismatch on save.', 409, 'req-409');
    render(<ErrorBoundary error={apiError} reset={vi.fn()} />);

    expect(screen.getByText('Version mismatch on save.')).toBeTruthy();
    expect(screen.getByText('409')).toBeTruthy();
    expect(screen.getByText('CONFLICT')).toBeTruthy();
    expect(screen.getByText('req-409')).toBeTruthy();
  });

  it('renders full error details when AuthorProblemsPage fails to load drafts', async () => {
    vi.mocked(studioApi.listAuthorDrafts).mockRejectedValueOnce(
      new ApiError('SERVICE_UNAVAILABLE', 'Postgres connection refused.', 503, 'req-503'),
    );

    const jsx = await AuthorProblemsPage();
    render(jsx);

    expect(screen.getByRole('alert')).toBeTruthy();
    expect(screen.getByText('Postgres connection refused.')).toBeTruthy();
    expect(screen.getByText('503')).toBeTruthy();
    expect(screen.getByText('SERVICE_UNAVAILABLE')).toBeTruthy();
    expect(screen.getByText('req-503')).toBeTruthy();
  });
});
