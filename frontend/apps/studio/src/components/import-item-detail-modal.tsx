'use client';

import { useEffect, useRef } from 'react';
import type { ImportItemAssessment } from '@ioai/api-client';

function formatTitle(title: Record<string, unknown> | null | undefined, index: number): string {
  if (!title) return `Problem #${index + 1}`;
  const en = typeof title.en === 'string' ? title.en.trim() : '';
  const vi = typeof title.vi === 'string' ? title.vi.trim() : '';
  if (en && vi) return `${en} / ${vi}`;
  return en || vi || `Problem #${index + 1}`;
}

export function ImportItemDetailModal({
  item,
  onClose,
}: {
  item: ImportItemAssessment;
  onClose: () => void;
}) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    closeButtonRef.current?.focus();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
        return;
      }
      if (event.key !== 'Tab') return;
      const dialog = dialogRef.current;
      if (!dialog) return;
      const focusable = Array.from(
        dialog.querySelectorAll<HTMLElement>(
          'button:not([disabled]), a[href], input:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      );
      if (focusable.length === 0) return;
      const first = focusable[0]!;
      const last = focusable[focusable.length - 1]!;
      if (event.shiftKey) {
        if (document.activeElement === first || !dialog.contains(document.activeElement)) {
          event.preventDefault();
          last.focus();
        }
      } else if (document.activeElement === last || !dialog.contains(document.activeElement)) {
        event.preventDefault();
        first.focus();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [onClose]);

  const title = formatTitle(item.title, item.index);
  const previewContent = (item.preview?.content ?? null) as Record<string, unknown> | null;
  const previewBlocks = Array.isArray(previewContent?.blocks)
    ? (previewContent.blocks as Array<Record<string, unknown>>)
    : [];

  return (
    <div
      aria-labelledby="import-detail-title"
      aria-modal="true"
      className="import-detail-modal"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      role="dialog"
    >
      <div className="import-detail-dialog" ref={dialogRef}>
        <div className="import-detail-header">
          <div>
            <p className="eyebrow">Problem #{item.index + 1}</p>
            <h2 id="import-detail-title">{title}</h2>
          </div>
          <button
            aria-label="Close problem details"
            className="secondary-action"
            onClick={onClose}
            ref={closeButtonRef}
            type="button"
          >
            Close
          </button>
        </div>

        <div className="import-detail-body">
          <div className="import-detail-section">
            <h3>Summary &amp; Classification</h3>
            <p>
              <strong>Status:</strong> {item.status} ({item.importable ? 'Importable' : 'Blocked'})
            </p>
            <p>
              <strong>Task type:</strong> {item.task_type ?? '—'} ·{' '}
              <strong>Stage:</strong> {item.stage ?? '—'} ·{' '}
              <strong>Difficulty:</strong> {item.difficulty ?? '—'}
            </p>
            <p>
              <strong>Slug:</strong> <code>{item.slug ?? 'no-slug-set'}</code>
            </p>
          </div>

          {item.errors.length > 0 && (
            <div className="import-detail-section" role="region" aria-label="Structural errors">
              <h3>Structural errors ({item.errors.length})</h3>
              <ul>
                {item.errors.map((err, idx) => (
                  <li key={`${err.code}-${idx}`}>
                    <code>{err.field_path}</code> — {err.message} (<code>{err.code}</code>)
                  </li>
                ))}
              </ul>
            </div>
          )}

          {item.validation_errors.length > 0 && (
            <div className="import-detail-section" role="region" aria-label="Validation errors">
              <h3>Release 0 validation errors ({item.validation_errors.length})</h3>
              <ul>
                {item.validation_errors.map((issue, idx) => (
                  <li key={`${issue.code}-${idx}`}>
                    <strong>{issue.section}</strong> · <code>{issue.field_path}</code>: {issue.message}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {item.validation_warnings.length > 0 && (
            <div className="import-detail-section" role="region" aria-label="Validation warnings">
              <h3>Validation warnings ({item.validation_warnings.length})</h3>
              <ul>
                {item.validation_warnings.map((issue, idx) => (
                  <li key={`${issue.code}-${idx}`}>
                    <strong>{issue.section}</strong> · <code>{issue.field_path}</code>: {issue.message}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {previewBlocks.length > 0 && (
            <div className="import-detail-section" role="region" aria-label="Content blocks">
              <h3>Content blocks ({previewBlocks.length})</h3>
              <ul>
                {previewBlocks.map((block, idx) => {
                  const content = (block.content ?? {}) as Record<string, unknown>;
                  const enText = typeof content.en === 'string' ? content.en : '';
                  const viText = typeof content.vi === 'string' ? content.vi : '';
                  return (
                    <li key={idx}>
                      <strong>{String(block.kind ?? 'BLOCK')}</strong>: {enText || viText || '—'}
                    </li>
                  );
                })}
              </ul>
            </div>
          )}

          <div className="import-detail-section" role="region" aria-label="Raw JSON payload">
            <h3>Raw JSON preview</h3>
            <pre className="import-detail-pre">
              {JSON.stringify(item.preview, null, 2)}
            </pre>
          </div>
        </div>
      </div>
    </div>
  );
}
