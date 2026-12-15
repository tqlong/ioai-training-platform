'use client';

import { useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import type {
  CreatedImportedDraft,
  ImportItemAssessment,
  ImportProblemsRequest,
  ImportProblemsResponse,
  ProblemBundle,
} from '@ioai/api-client';
import { ApiError } from '@ioai/api-client';

import { studioApi } from '../api';
import { downloadJsonFile } from '../lib/download-json';
import { ImportItemDetailModal } from './import-item-detail-modal';

function itemTitleText(item: ImportItemAssessment): string {
  const en = typeof item.title?.en === 'string' ? item.title.en.trim() : '';
  const vi = typeof item.title?.vi === 'string' ? item.title.vi.trim() : '';
  return en || vi || `Problem #${item.index + 1}`;
}

function statusBadgeLabel(status: string): string {
  if (status === 'READY') return '✓ Ready (0 errors)';
  if (status === 'DRAFT_WITH_ISSUES') return '⚠ Draft';
  return '✕ Error';
}

function conciseStatusDetail(item: ImportItemAssessment): string {
  if (item.status === 'READY') {
    return 'Ready to import as draft';
  }
  if (item.status === 'DRAFT_WITH_ISSUES') {
    const total = item.validation_errors.length + item.validation_warnings.length;
    const first = item.validation_errors[0] ?? item.validation_warnings[0];
    return `${total} issue${total === 1 ? '' : 's'}${first ? ` · ${first.message}` : ''}`;
  }
  const firstError = item.errors[0];
  return `Error (${item.errors.length})${firstError ? ` · ${firstError.message}` : ''}`;
}

export function ProblemImportView({
  importProblems = studioApi.importAuthorProblems,
  getImportTemplate = studioApi.getAuthorImportTemplate,
  variant = 'page',
  onClose,
  onImported,
  onDetailOpenChange,
}: {
  importProblems?: (request: ImportProblemsRequest) => Promise<ImportProblemsResponse>;
  getImportTemplate?: () => Promise<ProblemBundle>;
  variant?: 'page' | 'modal';
  onClose?: () => void;
  onImported?: (created: CreatedImportedDraft[]) => void;
  onDetailOpenChange?: (open: boolean) => void;
}) {
  const [rawProblems, setRawProblems] = useState<Array<Record<string, unknown>>>([]);
  const [schemaVersion, setSchemaVersion] = useState('1.0');
  const [fileName, setFileName] = useState('');
  const [assessments, setAssessments] = useState<ImportItemAssessment[]>([]);
  const [selectedIndices, setSelectedIndices] = useState<Set<number>>(new Set());
  const [createdDrafts, setCreatedDrafts] = useState<CreatedImportedDraft[] | null>(null);
  const [errorMessage, setErrorMessage] = useState('');
  const [checking, setChecking] = useState(false);
  const [committing, setCommitting] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [detailItem, setDetailItem] = useState<ImportItemAssessment | null>(null);
  const viewTriggerRef = useRef<HTMLButtonElement | null>(null);

  const importableItems = useMemo(
    () => assessments.filter((item) => item.importable),
    [assessments],
  );
  const allImportableSelected = importableItems.length > 0
    && importableItems.every((item) => selectedIndices.has(item.index));

  const processFile = async (file: File) => {
    setErrorMessage('');
    setCreatedDrafts(null);
    setFileName(file.name);
    let parsed: unknown;
    try {
      const text = await file.text();
      parsed = JSON.parse(text);
    } catch {
      setAssessments([]);
      setRawProblems([]);
      setSelectedIndices(new Set());
      setErrorMessage('The selected file is not valid JSON.');
      return;
    }

    if (
      typeof parsed !== 'object'
      || parsed === null
      || !('problems' in parsed)
      || !Array.isArray((parsed as { problems: unknown }).problems)
    ) {
      setAssessments([]);
      setRawProblems([]);
      setSelectedIndices(new Set());
      setErrorMessage('JSON file must be an object containing a "problems" array.');
      return;
    }

    const bundle = parsed as { schema_version?: unknown; problems: Array<Record<string, unknown>> };
    const version = typeof bundle.schema_version === 'string' && bundle.schema_version.trim()
      ? bundle.schema_version.trim()
      : '1.0';

    if (bundle.problems.length === 0) {
      setAssessments([]);
      setRawProblems([]);
      setSelectedIndices(new Set());
      setErrorMessage('The "problems" array is empty.');
      return;
    }

    setChecking(true);
    try {
      const report = await importProblems({
        schema_version: version,
        dry_run: true,
        problems: bundle.problems,
      });
      setSchemaVersion(version);
      setRawProblems(bundle.problems);
      setAssessments(report.items);
      setSelectedIndices(
        new Set(report.items.filter((item) => item.importable).map((item) => item.index)),
      );
    } catch (caught) {
      setAssessments([]);
      setRawProblems([]);
      setSelectedIndices(new Set());
      setErrorMessage(
        caught instanceof ApiError ? caught.message : 'Could not validate the uploaded JSON bundle.',
      );
    } finally {
      setChecking(false);
    }
  };

  const toggleAllImportable = () => {
    if (allImportableSelected) {
      setSelectedIndices(new Set());
    } else {
      setSelectedIndices(new Set(importableItems.map((item) => item.index)));
    }
  };

  const toggleRow = (index: number) => {
    setSelectedIndices((current) => {
      const next = new Set(current);
      if (next.has(index)) {
        next.delete(index);
      } else {
        next.add(index);
      }
      return next;
    });
  };

  const handleCommit = async () => {
    const selectedProblems = assessments
      .filter((item) => item.importable && selectedIndices.has(item.index))
      .map((item) => rawProblems[item.index])
      .filter((item): item is Record<string, unknown> => item !== undefined);

    if (selectedProblems.length === 0) return;
    setCommitting(true);
    setErrorMessage('');
    try {
      const result = await importProblems({
        schema_version: schemaVersion,
        dry_run: false,
        problems: selectedProblems,
      });
      setCreatedDrafts(result.created);
      onImported?.(result.created);
    } catch (caught) {
      setErrorMessage(
        caught instanceof ApiError ? caught.message : 'Failed to import selected drafts.',
      );
    } finally {
      setCommitting(false);
    }
  };

  const handleDownloadTemplate = async () => {
    setErrorMessage('');
    try {
      const template = await getImportTemplate();
      downloadJsonFile(template, 'ioai-problems-template.json');
    } catch (caught) {
      setErrorMessage(
        caught instanceof ApiError ? caught.message : 'Could not download the template file.',
      );
    }
  };

  const isModal = variant === 'modal';

  return (
    <section
      aria-labelledby="import-problems-title"
      className={isModal ? 'import-popup-content' : 'studio-page'}
    >
      {isModal ? (
        <div className="import-detail-header">
          <div>
            <p className="eyebrow">Bulk authoring</p>
            <h2 id="import-problems-title">Import problems from JSON</h2>
          </div>
          <button
            aria-label="Close import popup"
            className="secondary-action"
            onClick={onClose}
            type="button"
          >
            Close
          </button>
        </div>
      ) : (
        <div className="page-heading">
          <div>
            <p className="eyebrow">Bulk authoring</p>
            <h1 id="import-problems-title">Import problems from JSON</h1>
            <p>
              Upload a JSON bundle containing one or more problems (same or mixed task types) to create new drafts.
            </p>
          </div>
          <div className="page-heading-actions">
            <Link className="secondary-action" href="/author/problems">
              Back to problems
            </Link>
          </div>
        </div>
      )}

      <div
        className={`import-dropzone${dragging ? ' is-dragging' : ''}`}
        onDragOver={(event) => {
          event.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(event) => {
          event.preventDefault();
          setDragging(false);
          const file = event.dataTransfer.files?.[0];
          if (file) void processFile(file);
        }}
      >
        <div>
          <strong>{fileName ? `Loaded: ${fileName}` : 'Choose a .json bundle file'}</strong>
          <p className="import-status-detail">
            Supports up to 200 problems per batch across all 5 Release 0 task types.
          </p>
        </div>
        <div className="import-dropzone-actions">
          <label className="primary-action" style={{ cursor: 'pointer' }}>
            {checking ? 'Validating...' : 'Choose JSON file'}
            <input
              accept=".json,application/json"
              aria-label="Choose JSON file"
              className="sr-only"
              disabled={checking || committing}
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) void processFile(file);
              }}
              type="file"
            />
          </label>
          <button
            className="secondary-action"
            onClick={() => { void handleDownloadTemplate(); }}
            type="button"
          >
            Download template (5 types)
          </button>
        </div>
      </div>

      {errorMessage && (
        <p className="import-status-detail" role="alert" style={{ color: '#9f1239', marginBottom: '1rem' }}>
          {errorMessage}
        </p>
      )}

      {createdDrafts !== null && (
        <div className="import-success-banner" role="status">
          <strong>Imported {createdDrafts.length} draft{createdDrafts.length === 1 ? '' : 's'} successfully.</strong>
          <ul>
            {createdDrafts.map((draft) => (
              <li key={draft.revision_id}>
                <Link href={`/author/problems/${draft.problem_id}`}>
                  {typeof draft.title?.en === 'string' && draft.title.en
                    ? draft.title.en
                    : draft.slug ?? draft.problem_id}
                </Link>{' '}
                (<code>{draft.problem_id}</code>)
              </li>
            ))}
          </ul>
          {isModal ? (
            <button className="primary-action" onClick={onClose} type="button">
              Done
            </button>
          ) : (
            <Link className="primary-action" href="/author/problems">
              Return to author problems
            </Link>
          )}
        </div>
      )}

      {assessments.length > 0 && (
        <>
          <div className="draft-table-wrap">
            <table className="import-summary-table">
              <caption className="sr-only">Import validation summary</caption>
              <thead>
                <tr>
                  <th className="col-select" scope="col">
                    <input
                      aria-label="Select all importable problems"
                      checked={allImportableSelected}
                      disabled={importableItems.length === 0 || committing}
                      onChange={toggleAllImportable}
                      type="checkbox"
                    />
                  </th>
                  <th scope="col">Problem &amp; Type</th>
                  <th scope="col">Status / Errors</th>
                  <th className="col-actions" scope="col">Details</th>
                </tr>
              </thead>
              <tbody>
                {assessments.map((item) => {
                  const title = itemTitleText(item);
                  const statusKey = item.status.toLowerCase();
                  return (
                    <tr key={item.index}>
                      <td className="col-select">
                        <input
                          aria-label={`Select problem ${item.index + 1}: ${title}`}
                          checked={selectedIndices.has(item.index)}
                          disabled={!item.importable || committing}
                          onChange={() => toggleRow(item.index)}
                          type="checkbox"
                        />
                      </td>
                      <td>
                        <div className="problem-cell">
                          <strong>
                            #{item.index + 1} · {title}
                          </strong>
                          <span className="problem-slug-text">
                            {item.task_type ?? 'UNKNOWN_TYPE'}
                            {item.slug ? ` · ${item.slug}` : ''}
                          </span>
                        </div>
                      </td>
                      <td>
                        <div className="import-status-cell">
                          <span className="import-status-badge" data-status={statusKey}>
                            {statusBadgeLabel(item.status)}
                          </span>
                          <span className="import-status-detail">
                            {conciseStatusDetail(item)}
                          </span>
                        </div>
                      </td>
                      <td className="col-actions-cell">
                        <button
                          aria-label={`View problem ${item.index + 1}: ${title}`}
                          className="secondary-action"
                          onClick={(event) => {
                            viewTriggerRef.current = event.currentTarget;
                            setDetailItem(item);
                            onDetailOpenChange?.(true);
                          }}
                          type="button"
                        >
                          View
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="import-footer-bar">
            <span>
              Selected <strong>{selectedIndices.size}</strong> of{' '}
              <strong>{importableItems.length}</strong> importable problems (total {assessments.length})
            </span>
            <div className="import-footer-actions">
              {isModal ? (
                <button
                  className="secondary-action"
                  disabled={committing}
                  onClick={onClose}
                  type="button"
                >
                  Cancel
                </button>
              ) : (
                <Link className="secondary-action" href="/author/problems">
                  Cancel
                </Link>
              )}
              <button
                className="primary-action"
                disabled={selectedIndices.size === 0 || committing}
                onClick={() => { void handleCommit(); }}
                type="button"
              >
                {committing ? 'Importing...' : `Import ${selectedIndices.size} drafts`}
              </button>
            </div>
          </div>
        </>
      )}

      {detailItem && (
        <ImportItemDetailModal
          item={detailItem}
          onClose={() => {
            setDetailItem(null);
            onDetailOpenChange?.(false);
            viewTriggerRef.current?.focus();
          }}
        />
      )}
    </section>
  );
}
