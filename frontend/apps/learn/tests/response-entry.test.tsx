import { fireEvent, render, screen, waitFor } from '@testing-library/react';

import { ResponseEntry } from '../src/components/response-entry';


const schema = { type: 'QUIZ_SINGLE', choices: [
  { id: 'a', content: { en: 'Alpha', vi: 'An-pha' } },
  { id: 'b', content: { en: 'Beta', vi: 'Bê-ta' } },
] };

it('retries safely with one key and renders actionable assessment feedback', async () => {
  const submit = vi.fn()
    .mockRejectedValueOnce(new Error('provider secret'))
    .mockResolvedValueOnce({ attempt_id: 'a1', outcome: 'ACCEPTED_RESULT', score: '0.5', passed: false, components: [{ method: 'EXACT_MATCH', score: '0.5' }], message: 'Your answer was assessed.' });
  render(<ResponseEntry slug="metrics" title="Metrics" schema={schema} submit={submit} keyGenerator={() => 'stable-key'} />);
  fireEvent.click(screen.getByRole('radio', { name: 'Alpha' }));
  fireEvent.click(screen.getByRole('button', { name: 'Submit answer' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('could not be assessed');
  expect(screen.getByRole('radio', { name: 'Alpha' })).toBeChecked();
  fireEvent.click(screen.getByRole('button', { name: 'Try submission again' }));
  expect(await screen.findByText('Score: 0.5')).toBeInTheDocument();
  await waitFor(() => expect(submit).toHaveBeenCalledTimes(2));
  expect(submit.mock.calls[0][1].submission_key).toBe('stable-key');
  expect(submit.mock.calls[1][1].submission_key).toBe('stable-key');
  expect(submit.mock.calls[0][1].receipt).toBe('stable-key');
  expect(submit.mock.calls[1][1].receipt).toBe('stable-key');
});

it('renders pending assessment without claiming completion', async () => {
  const submit = vi.fn().mockResolvedValue({ attempt_id: 'a1', outcome: 'PENDING_ASSESSMENT', message: 'Your answer is waiting for assessment.' });
  render(<ResponseEntry slug="metrics" title="Metrics" schema={schema} submit={submit} keyGenerator={() => 'key'} />);
  fireEvent.click(screen.getByRole('radio', { name: 'Beta' }));
  fireEvent.click(screen.getByRole('button', { name: 'Submit answer' }));
  expect(await screen.findByText('Your answer is waiting for assessment.')).toBeInTheDocument();
  expect(document.body).not.toHaveTextContent('Completed');
});

it('falls back to getRandomValues when crypto.randomUUID is unavailable (HTTP LAN)', async () => {
  const originalCrypto = globalThis.crypto;
  vi.stubGlobal('crypto', {
    getRandomValues: originalCrypto.getRandomValues.bind(originalCrypto),
  });
  try {
    const submit = vi.fn().mockResolvedValue({
      attempt_id: 'a2',
      outcome: 'PENDING_ASSESSMENT',
      message: 'Your answer is waiting for assessment.',
    });
    render(<ResponseEntry slug="metrics" title="Metrics" schema={schema} submit={submit} />);
    fireEvent.click(screen.getByRole('radio', { name: 'Alpha' }));
    fireEvent.click(screen.getByRole('button', { name: 'Submit answer' }));
    expect(await screen.findByText('Your answer is waiting for assessment.')).toBeInTheDocument();
    const uuidV4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
    expect(submit).toHaveBeenCalledTimes(1);
    expect(submit.mock.calls[0][1].submission_key).toMatch(uuidV4);
    expect(submit.mock.calls[0][1].receipt).toMatch(uuidV4);
  } finally {
    vi.unstubAllGlobals();
  }
});

it('keeps a persistent status live region and issues fresh keys after a successful submission', async () => {
  let seq = 0;
  const submit = vi.fn()
    .mockResolvedValueOnce({ attempt_id: 'a1', outcome: 'ACCEPTED_RESULT', score: '0.0', passed: false, components: [], message: 'Incorrect answer.' })
    .mockResolvedValueOnce({ attempt_id: 'a2', outcome: 'ACCEPTED_RESULT', score: '1.0', passed: true, components: [], message: 'Correct answer.' });

  render(
    <ResponseEntry
      slug="metrics"
      title="Metrics"
      schema={schema}
      submit={submit}
      keyGenerator={() => `key-${++seq}`}
    />,
  );

  // Live region must exist in the DOM before submission so NVDA/Firefox announces updates
  const statusRegion = screen.getByRole('status');
  expect(statusRegion).toHaveAttribute('aria-live', 'polite');

  fireEvent.click(screen.getByRole('radio', { name: 'Alpha' }));
  fireEvent.click(screen.getByRole('button', { name: 'Submit answer' }));
  expect(await screen.findByText('Incorrect answer.')).toBeInTheDocument();
  expect(screen.getByRole('status')).toBe(statusRegion);

  fireEvent.click(screen.getByRole('radio', { name: 'Beta' }));
  fireEvent.click(screen.getByRole('button', { name: 'Submit answer' }));
  expect(await screen.findByText('Correct answer.')).toBeInTheDocument();

  expect(submit).toHaveBeenCalledTimes(2);
  expect(submit.mock.calls[0][1].submission_key).toBe('key-1');
  expect(submit.mock.calls[1][1].submission_key).toBe('key-3');
  expect(submit.mock.calls[0][1].receipt).toBe('key-2');
  expect(submit.mock.calls[1][1].receipt).toBe('key-4');
});
