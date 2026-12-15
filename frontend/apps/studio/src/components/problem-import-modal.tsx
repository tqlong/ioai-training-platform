'use client';

import { useEffect, useRef, useState } from 'react';
import type {
  CreatedImportedDraft,
  ImportProblemsRequest,
  ImportProblemsResponse,
  ProblemBundle,
} from '@ioai/api-client';

import { ProblemImportView } from './problem-import-view';

export function ProblemImportModal({
  onClose,
  onImported,
  importProblems,
  getImportTemplate,
}: {
  onClose: () => void;
  onImported?: (created: CreatedImportedDraft[]) => void;
  importProblems?: (request: ImportProblemsRequest) => Promise<ImportProblemsResponse>;
  getImportTemplate?: () => Promise<ProblemBundle>;
}) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const [detailOpen, setDetailOpen] = useState(false);

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const focusTimer = window.setTimeout(() => {
      const dialog = dialogRef.current;
      if (!dialog) return;
      const closeBtn = dialog.querySelector<HTMLElement>('button[aria-label="Close import popup"]');
      closeBtn?.focus();
    }, 0);

    const handleKeyDown = (event: KeyboardEvent) => {
      if (detailOpen) return;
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
      window.clearTimeout(focusTimer);
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [detailOpen, onClose]);

  return (
    <div
      aria-labelledby="import-problems-title"
      aria-modal="true"
      className="import-popup-backdrop"
      onClick={(event) => {
        if (event.target === event.currentTarget && !detailOpen) {
          onClose();
        }
      }}
      role="dialog"
    >
      <div className="import-popup-dialog" ref={dialogRef}>
        <ProblemImportView
          getImportTemplate={getImportTemplate}
          importProblems={importProblems}
          onClose={onClose}
          onDetailOpenChange={setDetailOpen}
          onImported={onImported}
          variant="modal"
        />
      </div>
    </div>
  );
}
