import { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';

import { AssessmentEditor, emptyAssessmentDraft, type AssessmentDraft } from '../src/components/assessment-editor';

describe('response and scoring editor', () => {
  it('renders only the selected response fields and clears stale configuration', () => {
    let value = emptyAssessmentDraft('NUMERIC_ANSWER');
    const { rerender } = render(<AssessmentEditor onChange={(next) => { value = next; }} value={value} />);
    expect(screen.getByRole('spinbutton', { name: 'Expected value' })).toBeTruthy();
    expect(screen.queryByRole('textbox', { name: 'Function signature' })).toBeNull();

    fireEvent.change(screen.getByRole('combobox', { name: 'Response type' }), { target: { value: 'CODE_FUNCTION' } });
    rerender(<AssessmentEditor onChange={(next) => { value = next; }} value={value} />);

    expect(screen.queryByRole('spinbutton', { name: 'Expected value' })).toBeNull();
    expect(screen.getByRole('textbox', { name: 'Function signature' })).toBeTruthy();
    expect(value.response).toMatchObject({ type: 'CODE_FUNCTION', language: 'PYTHON' });
    expect(value.response).not.toHaveProperty('expected');
  });

  it('prompts before switching response type when custom response data exists, and preserves data on cancel', () => {
    let value = emptyAssessmentDraft('NUMERIC_ANSWER');
    value.response.expected = '42';
    const { rerender } = render(
      <AssessmentEditor
        onChange={(next) => { value = next; }}
        value={value}
      />,
    );

    fireEvent.change(screen.getByRole('combobox', { name: 'Response type' }), { target: { value: 'CODE_FUNCTION' } });
    expect(screen.getByRole('dialog', { name: 'Change response type' })).toBeTruthy();
    expect(screen.getByTestId('modal-warning-icon')).toBeTruthy();
    expect(screen.getByTestId('modal-backdrop')).toBeTruthy();
    expect(screen.getByText(/discard your current response configuration/i)).toBeTruthy();
    expect(document.body.style.overflow).toBe('hidden');
    
    const cancelBtn = screen.getByRole('button', { name: 'Cancel' });
    const confirmBtn = screen.getByRole('button', { name: 'Confirm change' });
    const modalDialog = screen.getByRole('dialog', { name: 'Change response type' });
    expect(document.activeElement).toBe(cancelBtn);

    // Tab key on Cancel wraps focus to Confirm button
    fireEvent.keyDown(cancelBtn, { key: 'Tab' });
    expect(document.activeElement).toBe(confirmBtn);

    // Shift+Tab on Confirm wraps focus back to Cancel button
    fireEvent.keyDown(confirmBtn, { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(cancelBtn);

    // Escape key closes modal and restores scroll
    fireEvent.keyDown(modalDialog, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'Change response type' })).toBeNull();
    expect(document.body.style.overflow).toBe('');
    expect(value.response.type).toBe('NUMERIC_ANSWER');

    // Trigger dialog again and confirm
    fireEvent.change(screen.getByRole('combobox', { name: 'Response type' }), { target: { value: 'CODE_FUNCTION' } });
    expect(screen.getByRole('dialog', { name: 'Change response type' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Confirm change' }));

    expect(screen.queryByRole('dialog', { name: 'Change response type' })).toBeNull();
    expect(value.response.type).toBe('CODE_FUNCTION');
    expect(value.response).not.toHaveProperty('expected');
    rerender(<AssessmentEditor onChange={(next) => { value = next; }} value={value} />);
    expect(screen.getByRole('textbox', { name: 'Function signature' })).toBeTruthy();
  });

  it('supports keyboard-safe repeated quiz choices', () => {
    let value = emptyAssessmentDraft('QUIZ_SINGLE');
    const { rerender } = render(<AssessmentEditor onChange={(next) => { value = next; }} value={value} />);
    fireEvent.click(screen.getByRole('button', { name: 'Add choice' }));
    rerender(<AssessmentEditor onChange={(next) => { value = next; }} value={value} />);
    expect(screen.getAllByRole('group', { name: /^Choice \d+$/ })).toHaveLength(3);
    fireEvent.click(screen.getByRole('button', { name: 'Remove choice 3' }));
    expect(value.response).toMatchObject({ type: 'QUIZ_SINGLE' });
    expect(value.response.choices).toHaveLength(2);
  });

  it('completes populated translations and highlights inconsistent recovered fields', () => {
    let value = emptyAssessmentDraft('QUIZ_SINGLE');
    const { rerender } = render(<AssessmentEditor onChange={(next) => { value = next; }} value={value} />);
    const english = screen.getAllByRole('textbox', { name: 'English' })[0]!;
    fireEvent.change(english, { target: { value: 'Choice A' } });
    expect((value.response.choices as Array<{ content: { en_state: string } }>)[0]?.content.en_state)
      .toBe('COMPLETE');

    const inconsistent = {
      ...value,
      response: {
        ...value.response,
        choices: [{
          id: 'A',
          content: { en: 'Recovered answer', vi: '', en_state: 'PENDING', vi_state: 'PENDING' },
        }, (value.response.choices as unknown[])[1]],
      },
    } as AssessmentDraft;
    rerender(<AssessmentEditor onChange={() => undefined} value={inconsistent} />);

    expect(screen.getAllByRole('textbox', { name: 'English' })[0]?.getAttribute('aria-invalid'))
      .toBe('true');
    expect(screen.getByRole('alert').textContent)
      .toContain('Choice 1 English has text but is marked pending');
  });

  it('displays the exact decimal total and blocks validation until 1.0', () => {
    let value = emptyAssessmentDraft('SHORT_ANSWER');
    const { rerender } = render(<AssessmentEditor onChange={(next) => { value = next; }} value={value} />);
    fireEvent.change(screen.getByRole('textbox', { name: 'Scoring weight 1' }), { target: { value: '0.3' } });
    rerender(<AssessmentEditor onChange={(next) => { value = next; }} value={value} />);
    expect(screen.getByText('Exact total: 0.3')).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toContain('must total exactly 1.0');
    expect(value.scoringValid).toBe(false);
  });

  it('requires structured point levels for human scoring and exposes the threshold', () => {
    let value = emptyAssessmentDraft('SHORT_ANSWER');
    const { rerender } = render(<AssessmentEditor onChange={next => { value = next; }} value={value} />);
    fireEvent.change(screen.getByRole('combobox', { name: 'Scoring method 1' }), { target: { value: 'RUBRIC_HUMAN' } });
    rerender(<AssessmentEditor onChange={next => { value = next; }} value={value} />);

    expect(screen.getByRole('group', { name: 'Human assessment rubric' })).toBeTruthy();
    expect(screen.getByRole('spinbutton', { name: 'Pass threshold' })).toHaveProperty('value', '1.0');
    expect(screen.getAllByRole('group', { name: /Performance level/ })).toHaveLength(2);
    expect(value.scoring.components[0]?.configuration).toMatchObject({
      criteria: [{ maximum_points: '1', levels: [{ points: '0' }, { points: '1' }] }],
    });
  });

  it('preserves input focus when editing stable IDs in rubric, quiz choices, and tests', () => {
    function StatefulAssessmentEditor({ initial }: { initial: AssessmentDraft }) {
      const [draft, setDraft] = useState(initial);
      return <AssessmentEditor onChange={setDraft} value={draft} />;
    }

    const rubricDraft = emptyAssessmentDraft('SHORT_ANSWER');
    rubricDraft.scoring.components[0] = {
      method: 'RUBRIC_HUMAN',
      weight: '1.0',
      configuration: {
        criteria: [{
          id: 'criterion-1',
          title: { en: '', vi: '', en_state: 'PENDING', vi_state: 'PENDING' },
          description: { en: '', vi: '', en_state: 'PENDING', vi_state: 'PENDING' },
          maximum_points: '1',
          levels: [
            { id: 'not-yet', label: { en: 'Not yet', vi: '', en_state: 'COMPLETE', vi_state: 'PENDING' }, description: { en: '', vi: '', en_state: 'PENDING', vi_state: 'PENDING' }, points: '0' },
            { id: 'complete', label: { en: 'Complete', vi: '', en_state: 'COMPLETE', vi_state: 'PENDING' }, description: { en: '', vi: '', en_state: 'PENDING', vi_state: 'PENDING' }, points: '1' },
          ],
        }],
        reviewer_guidance: null,
        exemplar: null,
      },
    };

    const { unmount } = render(<StatefulAssessmentEditor initial={rubricDraft} />);
    const criterionIdInput = screen.getByRole('textbox', { name: 'Stable ID' });
    criterionIdInput.focus();
    expect(document.activeElement).toBe(criterionIdInput);
    fireEvent.change(criterionIdInput, { target: { value: 'criterion-1a' } });
    expect(document.activeElement).toBe(criterionIdInput);

    const levelIdInput = screen.getAllByRole('textbox', { name: 'Level ID' })[0]!;
    levelIdInput.focus();
    expect(document.activeElement).toBe(levelIdInput);
    fireEvent.change(levelIdInput, { target: { value: 'not-yet-1' } });
    expect(document.activeElement).toBe(levelIdInput);
    unmount();

    const quizView = render(<StatefulAssessmentEditor initial={emptyAssessmentDraft('QUIZ_SINGLE')} />);
    const choiceIdInput = screen.getAllByRole('textbox', { name: 'Stable ID' })[0]!;
    choiceIdInput.focus();
    fireEvent.change(choiceIdInput, { target: { value: 'choice-1a' } });
    expect(document.activeElement).toBe(choiceIdInput);
    quizView.unmount();

    render(<StatefulAssessmentEditor initial={emptyAssessmentDraft('CODE_FUNCTION')} />);
    const testIdInput = screen.getAllByRole('textbox', { name: 'Stable ID' })[0]!;
    testIdInput.focus();
    fireEvent.change(testIdInput, { target: { value: 'test-1a' } });
    expect(document.activeElement).toBe(testIdInput);
  });
});
