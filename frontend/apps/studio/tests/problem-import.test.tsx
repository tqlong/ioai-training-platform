import type { ImportProblemsResponse } from '@ioai/api-client';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { vi } from 'vitest';

import { ProblemImportModal } from '../src/components/problem-import-modal';
import { ProblemImportView } from '../src/components/problem-import-view';

const dryRunReport: ImportProblemsResponse = {
  schema_version: '1.0',
  dry_run: true,
  items: [
    {
      index: 0,
      title: { en: 'Confusion Matrix Quiz', vi: 'Trắc nghiệm Ma trận nhầm lẫn' },
      slug: 'confusion-matrix-quiz',
      task_type: 'QUIZ_SINGLE',
      stage: 'AI_1_FOUNDATIONS',
      difficulty: 'EASY',
      status: 'READY',
      importable: true,
      errors: [],
      validation_errors: [],
      validation_warnings: [],
      preview: {
        slug: 'confusion-matrix-quiz',
        content: {
          title: { en: 'Confusion Matrix Quiz', vi: 'Trắc nghiệm Ma trận nhầm lẫn' },
          blocks: [{ kind: 'STATEMENT', content: { en: 'Pick TP.', vi: 'Chọn TP.' }, order: 1 }],
        },
      },
    },
    {
      index: 1,
      title: { en: 'Gradient Step Numeric', vi: '' },
      slug: 'gradient-step',
      task_type: 'NUMERIC_ANSWER',
      stage: 'AI_1_FOUNDATIONS',
      difficulty: 'EASY',
      status: 'DRAFT_WITH_ISSUES',
      importable: true,
      errors: [],
      validation_errors: [],
      validation_warnings: [
        {
          code: 'TRANSLATION_PENDING',
          section: 'CONTENT',
          field_path: 'content.title.vi',
          message: 'Translation is explicitly pending.',
          severity: 'WARNING',
        },
      ],
      preview: { slug: 'gradient-step' },
    },
    {
      index: 2,
      title: { en: 'Broken F1 Code', vi: 'Hàm F1 lỗi' },
      slug: 'broken-f1',
      task_type: 'CODE_FUNCTION',
      stage: 'AI_1_FOUNDATIONS',
      difficulty: 'MEDIUM',
      status: 'ERROR',
      importable: false,
      errors: [
        {
          code: 'INVALID_PROBLEM_PAYLOAD',
          field_path: 'scoring.components',
          message: 'scoring component weights must total exactly 1.0',
        },
      ],
      validation_errors: [],
      validation_warnings: [],
      preview: { slug: 'broken-f1' },
    },
  ],
  created: [],
};

describe('ProblemImportView', () => {
  it('renders summary table with errors in column 3, View modal on every row, and commits only selected importable rows', async () => {
    const bundlePayload = {
      schema_version: '1.0',
      problems: [
        { slug: 'confusion-matrix-quiz', content: { title: { en: 'Confusion Matrix Quiz' } } },
        { slug: 'gradient-step', content: { title: { en: 'Gradient Step Numeric' } } },
        { slug: 'broken-f1', content: { title: { en: 'Broken F1 Code' } } },
      ],
    };
    const importProblems = vi
      .fn()
      .mockResolvedValueOnce(dryRunReport)
      .mockResolvedValueOnce({
        schema_version: '1.0',
        dry_run: false,
        items: [dryRunReport.items[0]!],
        created: [
          {
            index: 0,
            problem_id: 'prob-new-1',
            revision_id: 'rev-new-1',
            slug: 'confusion-matrix-quiz',
            title: { en: 'Confusion Matrix Quiz', vi: 'Trắc nghiệm Ma trận nhầm lẫn' },
          },
        ],
      });

    render(<ProblemImportView importProblems={importProblems} />);

    const fileInput = screen.getByLabelText('Choose JSON file');
    const file = new File([JSON.stringify(bundlePayload)], 'batch.json', {
      type: 'application/json',
    });
    Object.defineProperty(file, 'text', {
      value: async () => JSON.stringify(bundlePayload),
    });

    fireEvent.change(fileInput, { target: { files: [file] } });

    await waitFor(() => {
      expect(importProblems).toHaveBeenCalledWith({
        schema_version: '1.0',
        dry_run: true,
        problems: bundlePayload.problems,
      });
    });

    // Summary rows: exactly 1 header + 3 data rows (no inline error expansion rows)
    const rows = screen.getAllByRole('row');
    expect(rows).toHaveLength(4);

    // Column 3 displays status & error concisely
    expect(within(rows[1]!).getByText(/✓ Ready \(0 errors\)/)).toBeTruthy();
    expect(within(rows[2]!).getByText(/1 issue · Translation is explicitly pending\./)).toBeTruthy();
    expect(within(rows[3]!).getByText(/Error \(1\) · scoring component weights must total exactly 1\.0/)).toBeTruthy();

    // Error row checkbox is disabled; valid rows are checked
    const row1Check = within(rows[1]!).getByRole('checkbox') as HTMLInputElement;
    const row2Check = within(rows[2]!).getByRole('checkbox') as HTMLInputElement;
    const row3Check = within(rows[3]!).getByRole('checkbox') as HTMLInputElement;
    expect(row1Check.checked).toBe(true);
    expect(row2Check.checked).toBe(true);
    expect(row3Check.disabled).toBe(true);
    expect(row3Check.checked).toBe(false);

    // View button works on BOTH valid (no-error) row and error row
    const validViewBtn = within(rows[1]!).getByRole('button', { name: /View problem 1/ });
    fireEvent.click(validViewBtn);
    const validDialog = screen.getByRole('dialog');
    const blocksRegion = within(validDialog).getByRole('region', { name: 'Content blocks' });
    expect(within(blocksRegion).getByText(/Pick TP\./)).toBeTruthy();
    fireEvent.click(within(validDialog).getByRole('button', { name: 'Close problem details' }));
    expect(screen.queryByRole('dialog')).toBeNull();

    const errorViewBtn = within(rows[3]!).getByRole('button', { name: /View problem 3/ });
    fireEvent.click(errorViewBtn);
    const errorDialog = screen.getByRole('dialog');
    expect(within(errorDialog).getByText(/scoring\.components/)).toBeTruthy();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();

    // Uncheck row 2 and commit only row 1
    fireEvent.click(row2Check);
    const commitBtn = screen.getByRole('button', { name: 'Import 1 drafts' });
    fireEvent.click(commitBtn);

    await waitFor(() => {
      expect(importProblems).toHaveBeenLastCalledWith({
        schema_version: '1.0',
        dry_run: false,
        problems: [bundlePayload.problems[0]],
      });
    });

    expect(screen.getByText(/Imported 1 draft successfully\./)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Confusion Matrix Quiz' }).getAttribute('href'))
      .toBe('/author/problems/prob-new-1');
  });

  it('keeps outer ProblemImportModal open when pressing Escape inside nested View detail modal', async () => {
    const bundlePayload = {
      schema_version: '1.0',
      problems: [{ slug: 'confusion-matrix-quiz', content: { title: { en: 'Confusion Matrix Quiz' } } }],
    };
    const importProblems = vi.fn().mockResolvedValue({
      ...dryRunReport,
      items: [dryRunReport.items[0]!],
    });
    const onClose = vi.fn();

    render(<ProblemImportModal importProblems={importProblems} onClose={onClose} />);

    const fileInput = screen.getByLabelText('Choose JSON file');
    const file = new File([JSON.stringify(bundlePayload)], 'batch.json', {
      type: 'application/json',
    });
    Object.defineProperty(file, 'text', {
      value: async () => JSON.stringify(bundlePayload),
    });
    fireEvent.change(fileInput, { target: { files: [file] } });

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /View problem 1/ })).toBeTruthy();
    });

    // Open nested View modal, then press Escape -> only nested modal closes
    fireEvent.click(screen.getByRole('button', { name: /View problem 1/ }));
    expect(screen.getByRole('dialog', { name: /Confusion Matrix Quiz/ })).toBeTruthy();

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: /Confusion Matrix Quiz/ })).toBeNull();
    expect(onClose).not.toHaveBeenCalled();

    // Press Escape again -> now outer import popup closes
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
