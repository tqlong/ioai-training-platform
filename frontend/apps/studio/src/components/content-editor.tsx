'use client';

import { useEffect, useRef, useState } from 'react';

export type TranslationState = 'COMPLETE' | 'PENDING';
export type LocalizedDraft = {
  en: string;
  vi: string;
  en_state: TranslationState;
  vi_state: TranslationState;
};
export type ContentDraft = {
  title: LocalizedDraft;
  summary: LocalizedDraft;
  objectives: LocalizedDraft[];
  blocks: Array<{
    kind: string;
    content: LocalizedDraft;
    order: number;
    reveal_order: number | null;
  }>;
};

const blankLocalized = (): LocalizedDraft => ({
  en: '', vi: '', en_state: 'PENDING', vi_state: 'PENDING',
});

const fieldHelp: Record<string, string> = {
  title: 'Use a concise learner-facing name that identifies the problem.',
  summary: 'Summarize what the learner will do and why it matters.',
  'learning objective': 'Use an observable verb + knowledge or skill + conditions or constraints',
  'problem statement': 'State the task, inputs, and required outcome without revealing the answer.',
  'provided information': 'Include the data, definitions, or context needed to solve the problem.',
  examples: 'Show representative inputs and outputs, including important edge cases.',
  'constraints and assumptions': 'State exact limits, assumptions, and permitted behavior.',
  hint: 'Give progressive guidance without disclosing the complete solution.',
  explanation: 'Explain the reasoning, method, and common mistakes after completion.',
  'feedback prompt': 'Describe useful feedback for correct and incorrect responses.',
};

export const emptyContentDraft = (): ContentDraft => ({
  title: blankLocalized(),
  summary: blankLocalized(),
  objectives: [blankLocalized()],
  blocks: [
    { kind: 'STATEMENT', content: blankLocalized(), order: 1, reveal_order: null },
    { kind: 'PROVIDED_INFORMATION', content: blankLocalized(), order: 2, reveal_order: null },
    { kind: 'EXAMPLE', content: blankLocalized(), order: 3, reveal_order: null },
    { kind: 'CONSTRAINT', content: blankLocalized(), order: 4, reveal_order: null },
    { kind: 'HINT', content: blankLocalized(), order: 5, reveal_order: 1 },
    { kind: 'EXPLANATION', content: blankLocalized(), order: 6, reveal_order: null },
    { kind: 'FEEDBACK', content: blankLocalized(), order: 7, reveal_order: null },
  ],
});

export function ContentEditor({
  value,
  onChange,
}: {
  value: ContentDraft;
  onChange: (value: ContentDraft) => void;
}) {
  const [language, setLanguage] = useState<'en' | 'vi'>('en');
  const [newBlockType, setNewBlockType] = useState('EXAMPLE');
  const sectionRef = useRef<HTMLElement>(null);
  const addBlockRef = useRef<HTMLButtonElement>(null);
  const pendingFocus = useRef<{ index: number; action: 'up' | 'down' | 'remove' } | null>(null);
  const languageName = language === 'en' ? 'English' : 'Vietnamese';

  useEffect(() => {
    const pending = pendingFocus.current;
    if (!pending) return;
    pendingFocus.current = null;
    const root = sectionRef.current;
    if (!root) return;
    const findButton = (label: string) => root.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]:not(:disabled)`);
    if (pending.action === 'remove') {
      if (value.blocks.length === 0) {
        addBlockRef.current?.focus();
        return;
      }
      const nextIndex = Math.min(pending.index, value.blocks.length - 1);
      findButton(`Remove block ${nextIndex + 1}`)?.focus();
      return;
    }
    const num = pending.index + 1;
    const opposite = pending.action === 'up' ? 'down' : 'up';
    (findButton(`Move block ${num} ${pending.action}`)
      ?? findButton(`Move block ${num} ${opposite}`)
      ?? findButton(`Remove block ${num}`))?.focus();
  }, [value.blocks]);
  const objectiveText = value.objectives[0]?.[language] ?? '';
  const objectiveWarning = language === 'en' && /^(know|learn|understand)\b/i.test(objectiveText.trim());

  const updateLocalized = (
    target: LocalizedDraft,
    nextText: string,
  ): LocalizedDraft => ({
    ...target,
    [language]: nextText,
    [`${language}_state`]: nextText.trim() ? 'COMPLETE' : 'PENDING',
  });
  const setPending = (pending: boolean) => {
    onChange({
      ...value,
      title: { ...value.title, [`${language}_state`]: pending ? 'PENDING' : 'COMPLETE' },
    });
  };
  const field = (
    label: string,
    target: LocalizedDraft,
    update: (next: LocalizedDraft) => void,
    multiline = true,
  ) => {
    const inputId = `field-content-${label.replaceAll(' ', '-')}-${language}`;
    const guidanceId = label === 'learning objective'
      ? 'objective-guidance'
      : `${inputId}-guidance`;
    const describedBy = `${guidanceId}${objectiveWarning && label === 'learning objective' ? ' objective-warning' : ''}`;
    return (
    <div className="editor-field">
      <div className="field-label-row">
        <label htmlFor={inputId}>{languageName} {label}<span aria-hidden="true" className="required-star"> *</span></label>
        <FieldHelp id={guidanceId} label={`${label[0]?.toUpperCase()}${label.slice(1)} help`} text={fieldHelp[label] ?? `Complete the ${label} for the learner.`} />
      </div>
      {multiline ? (
        <textarea
          aria-label={`${languageName} ${label}`}
          aria-describedby={describedBy}
          id={inputId}
          onChange={(event) => update(updateLocalized(target, event.target.value))}
          rows={label === 'title' ? 2 : 5}
          value={target[language]}
        />
      ) : (
        <input
          aria-label={`${languageName} ${label}`}
          aria-describedby={describedBy}
          id={inputId}
          onChange={(event) => update(updateLocalized(target, event.target.value))}
          value={target[language]}
        />
      )}
    </div>
    );
  };
  const renumber = (blocks: ContentDraft['blocks']) => blocks.map((block, index) => ({ ...block, order: index + 1 }));
  const moveBlock = (index: number, offset: -1 | 1) => {
    const target = index + offset;
    if (target < 0 || target >= value.blocks.length) return;
    pendingFocus.current = { index: target, action: offset === -1 ? 'up' : 'down' };
    const blocks = [...value.blocks];
    [blocks[index], blocks[target]] = [blocks[target]!, blocks[index]!];
    onChange({ ...value, blocks: renumber(blocks) });
  };
  const removeBlock = (index: number) => {
    pendingFocus.current = { index, action: 'remove' };
    onChange({ ...value, blocks: renumber(value.blocks.filter((_, itemIndex) => itemIndex !== index)) });
  };
  const addBlock = () => {
    const revealOrder = newBlockType === 'HINT'
      ? Math.max(0, ...value.blocks.filter((block) => block.kind === 'HINT').map((block) => block.reveal_order ?? 0)) + 1
      : null;
    onChange({ ...value, blocks: renumber([...value.blocks, { kind: newBlockType, content: blankLocalized(), order: value.blocks.length + 1, reveal_order: revealOrder }]) });
  };

  return (
    <section aria-labelledby="content-heading" className="editor-section" id="content" ref={sectionRef}>
      <div className="section-heading">
        <div>
          <h2 id="content-heading">Bilingual learner content</h2>
          <p>Edit one language at a time. Both translations remain in this draft.</p>
        </div>
        <div aria-label="Editing language" className="language-toggle" role="group">
          <button aria-label="Edit English" aria-pressed={language === 'en'} onClick={() => setLanguage('en')} type="button">EN</button>
          <button aria-label="Edit Vietnamese" aria-pressed={language === 'vi'} onClick={() => setLanguage('vi')} type="button">VI</button>
        </div>
      </div>

      {language === 'vi' && (
        <aside className="input-method-note">
          <strong>Use your system Vietnamese keyboard</strong>
          <span> Native UniKey, Simple Telex, or another OS input method is supported. Browser conversion is not enabled.</span>
        </aside>
      )}

      <label className="pending-control">
        <input
          checked={value.title[`${language}_state`] === 'PENDING'}
          onChange={(event) => setPending(event.target.checked)}
          type="checkbox"
        />
        <span>{languageName} translation pending</span>
      </label>
      {value.title[`${language}_state`] === 'PENDING' && (
        <p role="status">The {languageName} translation is pending.</p>
      )}

      {field('title', value.title, (title) => onChange({ ...value, title }), false)}
      {field('summary', value.summary, (summary) => onChange({ ...value, summary }))}
      {field('learning objective', value.objectives[0], (objective) => onChange({
        ...value, objectives: [objective, ...value.objectives.slice(1)],
      }))}
      {objectiveWarning && <p id="objective-warning" role="alert">Replace vague verbs such as know, learn, or understand with an observable verb.</p>}
      {value.blocks.map((block, index) => (
        <fieldset aria-label={`Content block ${index + 1}`} key={`${block.kind}-${block.order}`}>
          <legend>{blockLabel(block.kind)} · block {index + 1}</legend>
          {field(
            blockLabel(block.kind),
            block.content,
            (content) => onChange({
              ...value,
              blocks: value.blocks.map((item, itemIndex) => (
                itemIndex === index ? { ...item, content } : item
              )),
            }),
          )}
          <div className="repeated-actions">
            <button aria-label={`Move block ${index + 1} up`} disabled={index === 0} onClick={() => moveBlock(index, -1)} type="button">Move up</button>
            <button aria-label={`Move block ${index + 1} down`} disabled={index === value.blocks.length - 1} onClick={() => moveBlock(index, 1)} type="button">Move down</button>
            <button aria-label={`Remove block ${index + 1}`} onClick={() => removeBlock(index)} type="button">Remove</button>
          </div>
        </fieldset>
      ))}
      <div className="repeated-actions">
        <label><span>New block type</span><select aria-label="New block type" onChange={(event) => setNewBlockType(event.target.value)} value={newBlockType}>{['STATEMENT', 'PROVIDED_INFORMATION', 'EXAMPLE', 'CONSTRAINT', 'HINT', 'EXPLANATION', 'FEEDBACK'].map((kind) => <option key={kind} value={kind}>{blockLabel(kind)}</option>)}</select></label>
        <button onClick={addBlock} ref={addBlockRef} type="button">Add content block</button>
      </div>
    </section>
  );
}

function FieldHelp({ id, label, text }: { id: string; label: string; text: string }) {
  return (
    <span className="field-help">
      <button aria-describedby={id} aria-label={label} className="field-help-trigger" type="button">❓</button>
      <span className="field-help-tooltip" id={id} role="tooltip">{text}</span>
    </span>
  );
}

const blockLabel = (kind: string) => ({
  STATEMENT: 'problem statement',
  PROVIDED_INFORMATION: 'provided information',
  EXAMPLE: 'examples',
  CONSTRAINT: 'constraints and assumptions',
  HINT: 'hint',
  EXPLANATION: 'explanation',
  FEEDBACK: 'feedback prompt',
}[kind] ?? kind.toLowerCase());
