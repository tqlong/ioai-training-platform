import type { AuthorDraft, ValidationReport } from '@ioai/api-client';
import { ApiError } from '@ioai/api-client';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, vi } from 'vitest';

import { DraftEditor } from '../src/components/draft-editor';
import { studioApi } from '../src/api';

const draft: AuthorDraft = {
  problem_id: 'problem-1',
  revision_id: 'revision-1',
  version: 1,
  editorial_status: 'DRAFT',
  slug: null,
  content: null,
  metadata: null,
  response: null,
  scoring: null,
};

describe('draft editor coordinator', () => {
  afterEach(() => { localStorage.clear(); sessionStorage.clear(); vi.useRealTimers(); });
  it('owns draft identity and keeps editorial actions distinct', () => {
    render(<DraftEditor initialDraft={draft} />);

    expect(screen.getByRole('heading', { name: 'Edit problem' })).toBeTruthy();
    expect(screen.getByText('revision-1', { exact: false })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Save draft' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Validate draft' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Preview as learner' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Publish' })).toBeNull();
  });

  it('tracks dirty fields and saves against the current version', async () => {
    const calls: Array<{ revisionId: string; version: number; slug: string | null }> = [];
    render(
      <DraftEditor
        initialDraft={draft}
        saveDraft={async (revisionId, request) => {
          calls.push({
            revisionId,
            version: request.expected_version,
            slug: request.slug ?? null,
          });
          return { ...draft, version: 2, slug: request.slug ?? null };
        }}
      />,
    );

    fireEvent.change(screen.getByRole('textbox', { name: 'URL slug' }), {
      target: { value: 'metrics-basics' },
    });
    expect(screen.getByText('Unsaved changes')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));

    await waitFor(() => expect(screen.getByText('Saved')).toBeTruthy());
    expect(calls).toEqual([
      { revisionId: 'revision-1', version: 1, slug: 'metrics-basics' },
    ]);
    expect(screen.getByText('Version 2')).toBeTruthy();
  });

  it('generates a slug from the English title until the author edits it', () => {
    render(<DraftEditor initialDraft={draft} />);
    const title = screen.getByRole('textbox', { name: 'English title' });
    const slug = screen.getByRole('textbox', { name: 'URL slug' }) as HTMLInputElement;

    fireEvent.change(title, { target: { value: 'Hello, AI World!' } });
    expect(slug.value).toBe('hello-ai-world');

    fireEvent.change(slug, { target: { value: 'my-first-problem' } });
    fireEvent.change(title, { target: { value: 'A Different Title' } });
    expect(slug.value).toBe('my-first-problem');

    // Deleting the slug restores automatic generation for new titles
    fireEvent.change(slug, { target: { value: '' } });
    fireEvent.change(title, { target: { value: 'Brand New Title' } });
    expect(slug.value).toBe('brand-new-title');
  });

  it('displays recovery banner when local copy exists and allows restoring or discarding', () => {
    localStorage.setItem('ioai:studio:recovery:revision-1', JSON.stringify({
      schemaVersion: 1,
      problemId: 'problem-1',
      revisionId: 'revision-1',
      serverVersion: 1,
      slug: 'recovered-slug',
      content: {
        title: { en: 'Recovered Title', vi: 'Tiêu đề phục hồi', en_state: 'COMPLETE', vi_state: 'COMPLETE' },
        summary: { en: 'Recovered Summary', vi: 'Tóm tắt phục hồi', en_state: 'COMPLETE', vi_state: 'COMPLETE' },
        objectives: [{ en: 'Recovered Objective', vi: 'Mục tiêu phục hồi', en_state: 'COMPLETE', vi_state: 'COMPLETE' }],
        blocks: [],
      },
      curriculum: { stage: null, difficulty: null, task_type: null, primary_competency: null, secondary_competencies: [], topics: [], prerequisites: [] },
      assessment: { response: { type: 'QUIZ_SINGLE', choices: [] }, scoring: { response_type: 'QUIZ_SINGLE', pass_threshold: '1.0', components: [] }, scoringValid: true },
      resources: { expected_minutes: null, modalities: [], network: 'DENIED', compute_tier: null, runtime_class: null },
    }));

    render(<DraftEditor initialDraft={draft} />);

    expect(screen.getByRole('region', { name: 'Recover unsaved draft' })).toBeTruthy();
    const restoreBtn = screen.getByRole('button', { name: 'Restore local copy' });
    fireEvent.click(restoreBtn);

    expect((screen.getByRole('textbox', { name: 'URL slug' }) as HTMLInputElement).value).toBe('recovered-slug');
    expect((screen.getByRole('textbox', { name: 'English title' }) as HTMLInputElement).value).toBe('Recovered Title');
    expect(screen.queryByRole('region', { name: 'Recover unsaved draft' })).toBeNull();
  });

  it('coalesces idle changes and keeps a versioned recovery copy on failure', async () => {
    vi.useFakeTimers();
    const saveDraft = vi.fn(async () => { throw new Error('offline'); });
    render(<DraftEditor autosaveDelay={800} initialDraft={draft} saveDraft={saveDraft} />);
    fireEvent.change(screen.getByRole('textbox', { name: 'URL slug' }), { target: { value: 'first' } });
    fireEvent.change(screen.getByRole('textbox', { name: 'URL slug' }), { target: { value: 'second' } });
    await act(async () => { await vi.advanceTimersByTimeAsync(800); });
    expect(saveDraft).toHaveBeenCalledTimes(1);
    expect(screen.getByText('Save failed')).toBeTruthy();
    expect(JSON.parse(localStorage.getItem('ioai:studio:recovery:revision-1') ?? '{}')).toMatchObject({ schemaVersion: 1, slug: 'second', serverVersion: 1 });
  });

  it('keeps unsaved preview state stable instead of racing the autosave timer', async () => {
    vi.useFakeTimers();
    const saveDraft = vi.fn();
    render(<DraftEditor autosaveDelay={800} initialDraft={draft} saveDraft={saveDraft} />);
    fireEvent.change(screen.getByRole('textbox', { name: 'English title' }), {
      target: { value: 'Unsaved preview title' },
    });

    const previewLink = screen.getByRole('link', { name: 'Preview as learner' });
    previewLink.addEventListener('click', (event) => event.preventDefault());
    fireEvent.click(previewLink);
    await act(async () => { await vi.advanceTimersByTimeAsync(800); });

    expect(saveDraft).not.toHaveBeenCalled();
    expect(JSON.parse(sessionStorage.getItem('ioai:studio:preview:revision-1') ?? '{}'))
      .toMatchObject({
        expected_version: 1,
        unsaved_state: { content: { title: { en: 'Unsaved preview title' } } },
      });
  });

  it('requires an explicit choice after a revision conflict', async () => {
    render(<DraftEditor initialDraft={draft} saveDraft={async () => { throw new ApiError('REVISION_CONFLICT', 'Newer version', 409); }} />);
    fireEvent.change(screen.getByRole('textbox', { name: 'URL slug' }), { target: { value: 'mine' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    await waitFor(() => expect(screen.getByRole('dialog', { name: 'Resolve draft conflict' })).toBeTruthy());
    expect(screen.getByRole('button', { name: 'Keep local changes and retry' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Use server version' })).toBeTruthy();
  });

  it('ignores corrupt local recovery data without making the editor unusable', () => {
    localStorage.setItem('ioai:studio:recovery:revision-1', '{broken');
    render(<DraftEditor initialDraft={draft} />);
    expect(screen.queryByRole('dialog', { name: 'Recover unsaved draft' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Save draft' })).toBeTruthy();
  });

  it('remains editable when browser storage is unavailable', async () => {
    const storage = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new DOMException('blocked'); });
    render(<DraftEditor initialDraft={draft} saveDraft={async () => { throw new Error('offline'); }} />);
    fireEvent.change(screen.getByRole('textbox', { name: 'URL slug' }), { target: { value: 'still-here' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    await waitFor(() => expect(screen.getByText('Save failed')).toBeTruthy());
    expect((screen.getByRole('textbox', { name: 'URL slug' }) as HTMLInputElement).value).toBe('still-here');
    storage.mockRestore();
  });

  it('updates form fields with server version when choosing "Use server version"', async () => {
    const serverDraft: AuthorDraft = {
      ...draft,
      version: 2,
      slug: 'server-slug',
      content: {
        title: { en: 'Server Title', vi: 'Tiêu đề server', en_state: 'COMPLETE', vi_state: 'COMPLETE' },
        summary: { en: 'Server Summary', vi: 'Tóm tắt server', en_state: 'COMPLETE', vi_state: 'COMPLETE' },
        blocks: [],
        objectives: [{ en: 'Server Objective', vi: 'Mục tiêu server', en_state: 'COMPLETE', vi_state: 'COMPLETE' }],
      },
    };
    render(
      <DraftEditor
        initialDraft={draft}
        saveDraft={async () => { throw new ApiError('REVISION_CONFLICT', 'Newer version', 409); }}
        reloadDraft={async () => serverDraft}
      />,
    );
    fireEvent.change(screen.getByRole('textbox', { name: 'URL slug' }), { target: { value: 'local-slug' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    await waitFor(() => expect(screen.getByRole('dialog', { name: 'Resolve draft conflict' })).toBeTruthy());

    fireEvent.click(screen.getByRole('button', { name: 'Use server version' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Resolve draft conflict' })).toBeNull());

    expect((screen.getByRole('textbox', { name: 'URL slug' }) as HTMLInputElement).value).toBe('server-slug');
    expect((screen.getByRole('textbox', { name: 'English title' }) as HTMLInputElement).value).toBe('Server Title');
  });

  it('hides validation report immediately when a subsequent edit is made', async () => {
    const mockReport: ValidationReport = {
      revision_id: 'revision-1',
      revision_version: 1,
      publication_eligible: false,
      errors: [{ section: 'CONTENT', field_path: 'content.title.en', code: 'REQUIRED', message: 'Title is required.', severity: 'ERROR' }],
      warnings: [],
    };
    render(
      <DraftEditor
        initialDraft={draft}
        validateDraft={async () => mockReport}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Validate draft' }));
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Draft validation' })).toBeTruthy());

    fireEvent.change(screen.getByRole('textbox', { name: 'English title' }), { target: { value: 'New title' } });

    expect(screen.queryByText('Title is required.')).toBeNull();
    expect(screen.queryByText('Not eligible for publication')).toBeNull();
  });

  it('prompts confirmation when task type changes and response data exists, protecting custom data on cancel', async () => {
    vi.spyOn(studioApi, 'listAuthorVocabulary').mockImplementation(async ({ vocabularyType }) => {
      if (vocabularyType === 'TASK_TYPE') {
        return {
          items: [
            {
              identity: { vocabulary_type: 'TASK_TYPE', code: 'NUMERIC_ANSWER' },
              labels: { en: 'Numeric Answer', vi: 'Câu trả lời dạng số' },
              aliases: [],
              status: 'ACTIVE',
              parent_identity: null,
              breadcrumbs: [],
              availability: { is_available: true, reason_code: 'AVAILABLE', message: 'Available' },
            },
            {
              identity: { vocabulary_type: 'TASK_TYPE', code: 'CODE_FUNCTION' },
              labels: { en: 'Function Implementation', vi: 'Cài đặt hàm' },
              aliases: [],
              status: 'ACTIVE',
              parent_identity: null,
              breadcrumbs: [],
              availability: { is_available: true, reason_code: 'AVAILABLE', message: 'Available' },
            },
          ],
          count: 2,
        };
      }
      return { items: [], count: 0 };
    });

    const initialWithData: AuthorDraft = {
      ...draft,
      metadata: { task_type: ['TASK_TYPE', 'NUMERIC_ANSWER'], stage: ['PATHWAY_STAGE', 'AI_1_FOUNDATIONS'] },
      response: { type: 'NUMERIC_ANSWER', expected: '42' },
      scoring: { response_type: 'NUMERIC_ANSWER', pass_threshold: '1.0', components: [{ method: 'EXACT_MATCH', weight: '1.0', configuration: null }] },
    };
    render(<DraftEditor initialDraft={initialWithData} />);

    // Wait for curriculum loader
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Task type' })).toBeTruthy());

    fireEvent.change(screen.getByRole('combobox', { name: 'Task type' }), { target: { value: 'CODE_FUNCTION' } });

    // Should trigger the response type confirmation modal
    expect(await screen.findByRole('dialog', { name: 'Change response type' })).toBeTruthy();
    expect(screen.getByText(/discard your current response configuration/i)).toBeTruthy();

    // Cancel preserves numeric response
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog', { name: 'Change response type' })).toBeNull();
    expect(screen.getByRole('spinbutton', { name: 'Expected value' })).toBeTruthy();
    expect((screen.getByRole('combobox', { name: 'Response type' }) as HTMLSelectElement).value).toBe('NUMERIC_ANSWER');
  });

  it('supports 6-section navigation and auto-validates on save', async () => {
    const validateDraft = vi.fn(async () => ({
      revision_id: 'revision-1',
      revision_version: 1,
      publication_eligible: false,
      errors: [],
      warnings: [
        { code: 'TRANSLATION_PENDING', section: 'CONTENT', field_path: 'content.title.vi', message: 'Translation is explicitly pending.', severity: 'WARNING' },
      ],
    }));

    render(
      <DraftEditor
        initialDraft={draft}
        validateDraft={validateDraft}
        saveDraft={async () => ({ ...draft, version: 2 })}
      />,
    );

    // Navigation exists with sections
    expect(screen.getByRole('navigation', { name: 'Editor sections' })).toBeTruthy();
    expect(screen.getByRole('button', { name: /1\. Basics/i })).toBeTruthy();
    expect(screen.getByRole('button', { name: /2\. Content/i })).toBeTruthy();

    // Next section button navigates forward
    const nextBtn = screen.getByRole('button', { name: /Next section/i });
    fireEvent.click(nextBtn);
    expect(screen.getByRole('button', { name: /2\. Content/i }).getAttribute('data-active')).toBe('true');

    // Clicking section tab buttons in Left Rail directly switches active section
    const assessmentTab = screen.getByRole('button', { name: /3\. Response & scoring/i });
    fireEvent.click(assessmentTab);
    expect(assessmentTab.getAttribute('data-active')).toBe('true');

    const curriculumTab = screen.getByRole('button', { name: /4\. Curriculum/i });
    fireEvent.click(curriculumTab);
    expect(curriculumTab.getAttribute('data-active')).toBe('true');

    const resourcesTab = screen.getByRole('button', { name: /5\. Resources/i });
    fireEvent.click(resourcesTab);
    expect(resourcesTab.getAttribute('data-active')).toBe('true');

    const reviewTab = screen.getByRole('button', { name: /6\. Review & publish/i });
    fireEvent.click(reviewTab);
    expect(reviewTab.getAttribute('data-active')).toBe('true');

    const basicsTab = screen.getByRole('button', { name: /1\. Basics/i });
    fireEvent.click(basicsTab);
    expect(basicsTab.getAttribute('data-active')).toBe('true');

    // View mode toggle buttons
    const allModeBtn = screen.getByRole('button', { name: 'All' });
    fireEvent.click(allModeBtn);
    expect(allModeBtn.getAttribute('aria-pressed')).toBe('true');

    const focusModeBtn = screen.getByRole('button', { name: 'Focus' });
    fireEvent.click(focusModeBtn);
    expect(focusModeBtn.getAttribute('aria-pressed')).toBe('true');

    // No tick marks before validation
    expect(screen.queryByTestId('section-ok-badge')).toBeNull();

    // Trigger save and ensure auto-validate is called in background
    fireEvent.change(screen.getByRole('textbox', { name: 'URL slug' }), { target: { value: 'auto-val' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    await waitFor(() => expect(validateDraft).toHaveBeenCalled());
    await waitFor(() => expect(screen.getByText(/⚠ 1/)).toBeTruthy());
  });

  it('renders read-only mode for non-draft revisions disabling controls and Save draft', () => {
    const { container } = render(<DraftEditor initialDraft={{ ...draft, editorial_status: 'PUBLISHED' }} />);

    expect(screen.getByText('Read-only (published)')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Save draft' }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole('textbox', { name: 'URL slug' }) as HTMLInputElement).disabled).toBe(true);
    const fieldset = container.querySelector('fieldset');
    expect(fieldset?.disabled).toBe(true);
    expect(screen.getByText(/This revision is in/)).toBeTruthy();
  });

  it('locks down editor immediately after publication or non-draft status', async () => {
    // In DRAFT status, input is enabled
    const { unmount } = render(<DraftEditor initialDraft={{ ...draft, editorial_status: 'DRAFT' }} />);
    const slugInput = screen.getByRole('textbox', { name: 'URL slug' }) as HTMLInputElement;
    expect(slugInput.disabled).toBe(false);
    unmount();

    // In APPROVED status (ready to publish), input is read-only
    render(<DraftEditor initialDraft={{ ...draft, editorial_status: 'APPROVED', version: 3 }} />);
    const approvedSlugInput = screen.getByRole('textbox', { name: 'URL slug' }) as HTMLInputElement;
    expect(approvedSlugInput.disabled).toBe(true);

    // Navigate to review & publish section and verify Publish button exists
    const reviewTab = screen.getByRole('button', { name: /6\. Review & publish/i });
    fireEvent.click(reviewTab);
    expect(screen.getByRole('button', { name: 'Publish' })).toBeTruthy();
  });

  it('renders "All revisions" button and opens revision history modal dialog', async () => {
    const listRevisions = vi.fn(async () => ({
      count: 2,
      items: [
        {
          problem_id: 'problem-1',
          revision_id: 'revision-2',
          version: 2,
          editorial_status: 'DRAFT',
          last_saved_at: '2026-08-09T01:00:00Z',
          validation_summary: null,
          title: { en: 'Test Title' },
          slug: 'test-slug',
          summary: null,
        },
        {
          problem_id: 'problem-1',
          revision_id: 'revision-1',
          version: 1,
          editorial_status: 'PUBLISHED',
          last_saved_at: '2026-08-09T00:00:00Z',
          validation_summary: { publication_eligible: true },
          title: { en: 'Test Title' },
          slug: 'test-slug',
          summary: null,
        },
      ],
    }));

    render(
      <DraftEditor
        initialDraft={{ ...draft, revision_id: 'revision-2', version: 2 }}
        listRevisions={listRevisions}
      />,
    );

    const historyBtn = screen.getByRole('button', { name: 'View all revisions' });
    expect(historyBtn).toBeTruthy();
    expect(historyBtn.textContent).toBe('All revisions');

    // Click to open modal
    fireEvent.click(historyBtn);
    expect(listRevisions).toHaveBeenCalledWith('problem-1');

    // Modal dialog is open
    const dialog = await screen.findByRole('dialog', { name: /Revision history/ });
    expect(dialog).toBeTruthy();
    expect(screen.getByText('Problem #problem')).toBeTruthy();
    expect(screen.getByText('v2')).toBeTruthy();
    expect(screen.getByText('v1')).toBeTruthy();
    expect(screen.getByText('Viewing')).toBeTruthy();
    expect(screen.getByText('Current draft')).toBeTruthy();
    expect(screen.getByText('View snapshot')).toBeTruthy();
    expect(screen.getAllByText('Preview as Learner').length).toBeGreaterThan(0);

    // Clicking another revision navigates to that revision
    const assignMock = vi.fn();
    Object.defineProperty(window, 'location', {
      value: { assign: assignMock },
      writable: true,
    });
    const snapshotLink = screen.getByRole('link', { name: 'View snapshot' });
    fireEvent.click(snapshotLink);
    expect(assignMock).toHaveBeenCalledWith('/author/problems/problem-1?revision=revision-1');
  });

  it('switches section and focuses the target field when clicking a validation issue link', async () => {
    const validateDraft = vi.fn(async () => ({
      revision_id: 'revision-1',
      revision_version: 1,
      publication_eligible: false,
      errors: [
        {
          code: 'REQUIRED_CONTENT_MISSING',
          section: 'CONTENT' as const,
          field_path: 'content.title.en',
          message: 'Complete the English title.',
          severity: 'ERROR' as const,
        },
      ],
      warnings: [],
    }));

    render(<DraftEditor initialDraft={draft} validateDraft={validateDraft} />);

    fireEvent.click(screen.getByRole('button', { name: 'Validate draft' }));
    const errorLink = await screen.findByRole('link', { name: /Complete the English title/ });

    // Click while currently on the Basics section
    fireEvent.click(errorLink);
    await vi.waitFor(() => {
      expect(document.activeElement).toBe(document.getElementById('field-content-title-en'));
    });

    // Switch back to Basics and click the same link again
    fireEvent.click(screen.getAllByRole('button', { name: /Basics/i })[0]!);
    fireEvent.click(errorLink);
    await vi.waitFor(() => {
      expect(document.activeElement).toBe(document.getElementById('field-content-title-en'));
    });
  });

  it('does not steal focus on autosave validation and focuses content title when clicked', async () => {
    const validateDraft = vi.fn(async () => ({
      revision_id: 'revision-1',
      revision_version: 2,
      publication_eligible: false,
      errors: [
        {
          code: 'CURRICULUM_MISSING',
          section: 'CURRICULUM' as const,
          field_path: 'metadata.stage',
          message: 'Complete metadata.',
          severity: 'ERROR' as const,
        },
        {
          code: 'REQUIRED_CONTENT_MISSING',
          section: 'CONTENT' as const,
          field_path: 'content.title.en',
          message: 'Complete the English title.',
          severity: 'ERROR' as const,
        },
      ],
      warnings: [],
    }));
    const saveDraft = vi.fn(async (_id, req) => ({
      ...draft,
      version: 2,
      slug: req.slug ?? null,
    }));

    render(<DraftEditor autosaveDelay={2000} initialDraft={draft} saveDraft={saveDraft} validateDraft={validateDraft} />);

    const slugInput = screen.getByRole('textbox', { name: 'URL slug' });
    slugInput.focus();
    fireEvent.change(slugInput, { target: { value: 'my-slug' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));

    await waitFor(() => expect(validateDraft).toHaveBeenCalled());
    // Saving must not steal focus to the validation panel while editing
    expect(document.activeElement).toBe(slugInput);

    const titleErrorLink = await screen.findByRole('link', { name: /Complete the English title/ });
    fireEvent.click(titleErrorLink);
    await waitFor(() => {
      expect(document.activeElement).toBe(document.getElementById('field-content-title-en'));
    });
  });

  it('updates active section on scroll in All mode', async () => {
    render(<DraftEditor initialDraft={draft} />);

    fireEvent.click(screen.getByRole('button', { name: 'All' }));

    const basicsEl = document.getElementById('basics')!;
    const contentEl = document.getElementById('content')!;
    const assessmentEl = document.getElementById('response-scoring')!;
    const reviewEl = document.getElementById('review-publish')!;

    vi.spyOn(basicsEl, 'getBoundingClientRect').mockReturnValue({ top: -600, height: 300 } as DOMRect);
    vi.spyOn(contentEl, 'getBoundingClientRect').mockReturnValue({ top: -200, height: 300 } as DOMRect);
    vi.spyOn(assessmentEl, 'getBoundingClientRect').mockReturnValue({ top: 90, height: 300 } as DOMRect);
    vi.spyOn(reviewEl, 'getBoundingClientRect').mockReturnValue({ top: 500, height: 300 } as DOMRect);

    fireEvent.scroll(window);

    await waitFor(() => {
      const assessmentTab = screen.getByRole('button', { name: /3\. Response & Scoring/i });
      expect(assessmentTab.getAttribute('data-active')).toBe('true');
    });
  });

  it('offers Edit as new draft / Address changes / Create new draft in read-only banner for eligible statuses', async () => {
    const startRevision = vi.fn(async () => ({ ...draft, revision_id: 'rev-next', version: 4, editorial_status: 'DRAFT' }));
    const onOpenProblem = vi.fn();

    const { rerender } = render(
      <DraftEditor
        initialDraft={{ ...draft, revision_id: 'rev-in-review', editorial_status: 'IN_REVIEW', version: 2 }}
        onOpenProblem={onOpenProblem}
        startRevision={startRevision}
      />,
    );
    expect(screen.queryByRole('button', { name: /Edit as new draft|Address changes|Create new draft/ })).toBeNull();

    rerender(
      <DraftEditor
        initialDraft={{ ...draft, revision_id: 'rev-approved', editorial_status: 'APPROVED', version: 2 }}
        onOpenProblem={onOpenProblem}
        startRevision={startRevision}
      />,
    );
    expect(screen.queryByRole('button', { name: /Edit as new draft|Address changes|Create new draft/ })).toBeNull();

    rerender(
      <DraftEditor
        initialDraft={{ ...draft, revision_id: 'rev-changes', editorial_status: 'CHANGES_REQUESTED', version: 2 }}
        onOpenProblem={onOpenProblem}
        startRevision={startRevision}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Address changes' }));
    await waitFor(() => {
      expect(startRevision).toHaveBeenCalledWith('problem-1', expect.objectContaining({
        source_revision_id: 'rev-changes',
        expected_version: 2,
      }));
      expect(onOpenProblem).toHaveBeenCalledWith('problem-1');
    });

    rerender(
      <DraftEditor
        initialDraft={{ ...draft, revision_id: 'rev-archived', editorial_status: 'ARCHIVED', version: 3 }}
        onOpenProblem={onOpenProblem}
        startRevision={startRevision}
      />,
    );
    expect(screen.getByRole('button', { name: 'Create new draft' })).toBeTruthy();

    rerender(
      <DraftEditor
        initialDraft={{ ...draft, revision_id: 'rev-published', editorial_status: 'PUBLISHED', version: 3 }}
        onOpenProblem={onOpenProblem}
        startRevision={vi.fn(async () => {
          throw new ApiError('SUCCESSOR_EXISTS', 'A draft revision already exists.', 409);
        })}
      />,
    );
    const editTrigger = screen.getByRole('button', { name: 'Edit as new draft' });
    editTrigger.focus();
    fireEvent.click(editTrigger);

    const errorDialog = await screen.findByRole('alertdialog');
    expect(errorDialog.classList.contains('modal-dialog-centered')).toBe(true);
    expect(errorDialog.querySelector('.modal-error-icon-wrapper')).toBeTruthy();
    expect(errorDialog.textContent).toContain('A draft revision already exists.');
    const closeBtn = screen.getByRole('button', { name: 'Close' });
    expect(document.activeElement).toBe(closeBtn);

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(document.activeElement).toBe(editTrigger);
  });

  it('switches automatically from All mode to Focus mode when viewport narrows to <= 1023px', () => {
    const originalMatchMedia = window.matchMedia;
    let changeHandler: ((event: MediaQueryListEvent) => void) | undefined;
    window.matchMedia = vi.fn().mockImplementation((query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: (_event: string, listener: (event: MediaQueryListEvent) => void) => {
        changeHandler = listener;
      },
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }));

    try {
      const { container } = render(<DraftEditor initialDraft={draft} />);
      expect(window.matchMedia).toHaveBeenCalledWith('(max-width: 1023px)');
      const allBtn = screen.getByRole('button', { name: 'All' });
      const focusBtn = screen.getByRole('button', { name: 'Focus' });

      fireEvent.click(allBtn);
      expect(container.querySelector('.editor-workspace')?.classList.contains('view-all-mode')).toBe(true);
      expect(allBtn.getAttribute('aria-pressed')).toBe('true');

      act(() => {
        changeHandler?.({ matches: true } as MediaQueryListEvent);
      });
      expect(container.querySelector('.editor-workspace')?.classList.contains('focus-mode')).toBe(true);
      expect(focusBtn.getAttribute('aria-pressed')).toBe('true');
    } finally {
      window.matchMedia = originalMatchMedia;
    }
  });

  it('updates state when initialDraft prop changes to another revision', () => {
    const { rerender } = render(<DraftEditor initialDraft={{ ...draft, revision_id: 'rev-1', version: 1 }} />);
    expect(screen.getByText('rev-1')).toBeTruthy();
    expect(screen.getByText('Version 1')).toBeTruthy();

    rerender(<DraftEditor initialDraft={{ ...draft, revision_id: 'rev-2', version: 2, editorial_status: 'PUBLISHED' }} />);
    expect(screen.getByText('rev-2')).toBeTruthy();
    expect(screen.getByText('Version 2')).toBeTruthy();
    expect(screen.getAllByText('PUBLISHED').length).toBeGreaterThan(0);
  });
});

