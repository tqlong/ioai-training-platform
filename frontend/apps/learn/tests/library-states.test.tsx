import { fireEvent, render, screen } from '@testing-library/react';

import ErrorBoundary from '../app/error';
import Loading from '../app/loading';
import RootLayout from '../app/layout';

const mockRefresh = vi.fn();
vi.mock('next/navigation', () => ({
  usePathname: () => '/problems',
  useRouter: () => ({ refresh: mockRefresh }),
}));

describe('learner library resilient states', () => {
  it('keeps meaningful page and result dimensions while loading', () => {
    render(<Loading />);

    expect(screen.getByRole('status', { name: 'Loading problem library' }))
      .toHaveClass('library-skeleton');
    expect(screen.getAllByLabelText('Loading problem')).toHaveLength(5);
  });

  it('offers safe retry and feedback paths without exposing the error, and refreshes the router', () => {
    const reset = vi.fn();
    mockRefresh.mockClear();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    render(<ErrorBoundary error={new Error('postgres password secret')} reset={reset} />);

    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('Problem library unavailable');
    expect(alert).not.toHaveTextContent('postgres password secret');
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(mockRefresh).toHaveBeenCalledOnce();
    expect(reset).toHaveBeenCalledOnce();
    expect(screen.getByRole('link', { name: 'Send feedback' })).toHaveAttribute(
      'href',
      'mailto:feedback@ioai-official.org?subject=IOAI%20Learn%20problem%20library',
    );
  });

  it('provides an accessible skip link pointing to main content', () => {
    render(<RootLayout><div data-testid="content">Content</div></RootLayout>);
    const skipLink = screen.getByRole('link', { name: 'Skip to main content' });
    expect(skipLink).toBeInTheDocument();
    expect(skipLink).toHaveAttribute('href', '#main-content');
    expect(screen.getByRole('main')).toHaveAttribute('id', 'main-content');
  });
});
