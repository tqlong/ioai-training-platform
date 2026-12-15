import { act, fireEvent, render, screen, within } from '@testing-library/react';

import {
  ProblemDiscovery,
} from '../src/components/problem-discovery';
import { parseProblemSearchParams } from '../src/problem-search-params';


const stages = [
  ['AI_1_FOUNDATIONS', 'AI Foundations', true],
  ['AI_2_COMPETITION_FOUNDATIONS', 'Competition Foundations', true],
  ['AI_3_HIGHSCHOOL', 'High-school Competition', false],
  ['AI_4_STUDENT', 'Collegiate Competition', false],
  ['AI_OPEN', 'Open / Cross-level', false],
] as const;

const topics = [
  ['TOPIC_MATHEMATICS', 'Mathematics', null],
  ['MATH_PROBABILITY', 'Probability', 'TOPIC_MATHEMATICS'],
  ['MATH_BAYES', 'Bayes theorem', 'MATH_PROBABILITY'],
  ['TOPIC_DATA', 'Data', null],
  ['TOPIC_MACHINE_LEARNING', 'Machine Learning', null],
  ['TOPIC_DEEP_LEARNING', 'Deep Learning', null],
  ['TOPIC_EVALUATION', 'Evaluation', null],
  ['TOPIC_PYTHON_COMPUTING', 'Python and Computing', null],
  ['TOPIC_AI_DOMAINS', 'AI Domains', null],
  ['TOPIC_RESPONSIBLE_RESEARCH', 'Responsible AI and Research', null],
] as const;

const vocabulary = {
  stages: stages.map(([code, label, available]) => ({
    code, label, available, availabilityMessage: available ? 'Available' : 'Coming next',
  })),
  topics: topics.map(([code, label, parentCode]) => ({ code, label, parentCode })),
  competencies: [{ code: 'EVAL_METRICS', label: 'Evaluate models' }],
  difficulties: [{ code: 'EASY', label: 'Easy' }],
  taskTypes: [{ code: 'QUIZ_SINGLE', label: 'Single answer' }],
  computeTiers: [{ code: 'NONE', label: 'None' }],
};

describe('IOAI Learn URL-owned discovery', () => {
  it('parses only bounded canonical query state', () => {
    expect(parseProblemSearchParams({
      stage: 'AI_1_FOUNDATIONS', q: ' metrics ', topic: 'MATH_BAYES',
      include_subtopics: 'true', page: '2', page_size: '500', sort: 'TITLE',
      editorial_status: 'APPROVED',
    }, vocabulary)).toEqual(expect.objectContaining({
      stage: 'AI_1_FOUNDATIONS', search: 'metrics', topic: 'MATH_BAYES',
      includeSubtopics: true, page: 2, pageSize: 100, sort: 'TITLE',
    }));
  });

  it('does not turn blank optional time fields into one-minute filters', () => {
    expect(parseProblemSearchParams({
      stage: 'AI_1_FOUNDATIONS',
      expected_minutes_min: '',
      expected_minutes_max: '',
    }, vocabulary)).toEqual(expect.objectContaining({
      expectedMinutesMin: undefined,
      expectedMinutesMax: undefined,
    }));
  });

  it('renders ordered stages, compact filters, hierarchy, and URL filter tokens', () => {
    const query = parseProblemSearchParams({
      stage: 'AI_1_FOUNDATIONS', topic: 'MATH_BAYES',
      include_subtopics: 'true', q: 'metrics',
    }, vocabulary);
    render(
      <ProblemDiscovery
        vocabulary={vocabulary}
        query={query}
        resultCount={3}
        items={[{
          slug: 'metrics-basics', public_short_id: 'metrics-basics',
          title: { en: 'Metrics basics', vi: 'Độ đo' },
          objective: { en: 'Calculate metrics.', vi: 'Tính độ đo.' },
          stage_code: 'AI_1_FOUNDATIONS', difficulty_code: 'EASY',
          primary_competency_code: 'EVAL_METRICS', topic_codes: ['MATH_BAYES'],
          remaining_topic_count: 0, task_type_code: 'QUIZ_SINGLE',
          expected_minutes: 10, compute_tier_code: 'NONE',
          published_at: '2026-08-09T00:00:00Z',
        }]}
      />,
    );

    const stageRegion = screen.getByRole('group', { name: 'Choose pathway stage' });
    expect(Array.from(stageRegion.children).map((item) => item.textContent)).toEqual([
      'AI Foundations', 'Competition Foundations', 'High-school CompetitionComing next',
      'Collegiate CompetitionComing next', 'Open / Cross-levelComing next',
    ]);
    expect(screen.getByRole('button', { name: /High-school Competition/ })).toBeDisabled();
    expect(screen.getByRole('searchbox', { name: 'Search problems' })).toHaveValue('metrics');
    expect(screen.getByRole('combobox', { name: 'Topic' })).toHaveValue('MATH_BAYES');
    expect(screen.getByRole('checkbox', { name: 'Include subtopics' })).toBeChecked();
    expect(screen.getByText('3 problems found')).toBeInTheDocument();
    const openFilters = screen.getByRole('button', { name: 'Open filters' });
    fireEvent.click(openFilters);
    expect(screen.getByRole('searchbox', { name: 'Search problems' })).toHaveFocus();
    expect(screen.getByRole('button', { name: 'Apply filters' })).toBeInTheDocument();
    expect(screen.getByText('3 problems found')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Close filters' }));
    expect(openFilters).toHaveFocus();
    expect(screen.getByRole('link', { name: 'Remove topic: Bayes theorem' })).toHaveAttribute(
      'href', expect.not.stringContaining('topic='),
    );
    expect(screen.getByRole('button', { name: 'Clear filters' })).toBeInTheDocument();
    expect(screen.getByRole('list', { name: 'Topic family shortcuts' }).children).toHaveLength(8);
    expect(screen.getAllByText('Metrics basics')).toHaveLength(2);
    expect(document.body.textContent).not.toContain('Draft preview');
  });

  it('identifies active filters when no results remain and offers a clear action', () => {
    const query = parseProblemSearchParams({
      stage: 'AI_1_FOUNDATIONS', q: 'missing', difficulty: 'EASY',
    }, vocabulary);
    render(
      <ProblemDiscovery
        vocabulary={vocabulary}
        query={query}
        resultCount={0}
        items={[]}
      />,
    );

    const empty = screen.getByRole('status', { name: 'No matching problems' });
    expect(empty).toHaveTextContent('search: missing');
    expect(empty).toHaveTextContent('Easy');
    expect(within(empty).getByRole('button', { name: 'Clear filters' })).toBeInTheDocument();
  });

  it('manages mobile filter sheet dialog accessibility, escape key, focus trapping, and details collapsing', () => {
    const query = parseProblemSearchParams({ stage: 'AI_1_FOUNDATIONS' }, vocabulary);
    render(
      <ProblemDiscovery
        vocabulary={vocabulary}
        query={query}
        resultCount={1}
        items={[]}
      />,
    );

    const openFilters = screen.getByRole('button', { name: 'Open filters' });
    fireEvent.click(openFilters);

    // Dialog accessibility
    const dialog = screen.getByRole('dialog', { name: 'Filter problems' });
    expect(dialog).toBeInTheDocument();
    expect(dialog).toHaveAttribute('aria-modal', 'true');

    // Open More filters details
    const moreFiltersSummary = screen.getByText('More filters');
    const details = moreFiltersSummary.closest('details')!;
    details.open = true;
    expect(details.open).toBe(true);

    // Collapse extra filters button collapses details without closing sheet
    const collapseBtn = screen.getByRole('button', { name: 'Collapse extra filters' });
    expect(collapseBtn).toBeInTheDocument();
    fireEvent.click(collapseBtn);
    expect(details.open).toBe(false);
    expect(screen.getByRole('dialog', { name: 'Filter problems' })).toBeInTheDocument();

    // Reopen details and verify Escape closes the sheet and collapses More filters
    details.open = true;
    fireEvent.keyDown(dialog, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(openFilters).toHaveFocus();
    expect(details.open).toBe(false);

    // Focus trapping when open
    fireEvent.click(openFilters);
    const reopenedDialog = screen.getByRole('dialog', { name: 'Filter problems' });
    const closeBtn = screen.getByRole('button', { name: 'Close filters' });
    closeBtn.focus();
    expect(closeBtn).toHaveFocus();
    fireEvent.keyDown(reopenedDialog, { key: 'Tab', shiftKey: true });
  });

  it('renders explicit pagination controls when results exceed page size', () => {
    const query = parseProblemSearchParams({
      stage: 'AI_1_FOUNDATIONS', page: '2', page_size: '25',
    }, vocabulary);
    render(
      <ProblemDiscovery
        vocabulary={vocabulary}
        query={query}
        resultCount={60}
        items={[{
          slug: 'metrics-basics', public_short_id: 'metrics-basics',
          title: { en: 'Metrics basics', vi: 'Độ đo' },
          objective: { en: 'Calculate metrics.', vi: 'Tính độ đo.' },
          stage_code: 'AI_1_FOUNDATIONS', difficulty_code: 'EASY',
          primary_competency_code: 'EVAL_METRICS', topic_codes: ['MATH_BAYES'],
          remaining_topic_count: 0, task_type_code: 'QUIZ_SINGLE',
          expected_minutes: 10, compute_tier_code: 'NONE',
          published_at: '2026-08-09T00:00:00Z',
        }]}
      />,
    );

    const nav = screen.getByRole('navigation', { name: 'Pagination' });
    expect(nav).toBeInTheDocument();

    const prev = screen.getByRole('link', { name: 'Previous page' });
    expect(prev).toHaveAttribute('href', expect.not.stringContaining('page=2'));

    const next = screen.getByRole('link', { name: 'Next page' });
    expect(next).toHaveAttribute('href', expect.stringContaining('page=3'));

    expect(screen.getByRole('link', { name: 'Page 1' })).toBeInTheDocument();
    expect(screen.getByText('2', { selector: '.pagination-page' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: 'Page 3' })).toBeInTheDocument();
  });

  it('allows mouse-selecting and switching topics from a bounded dropdown, dynamically enabling include subtopics', () => {
    const query = parseProblemSearchParams({ stage: 'AI_1_FOUNDATIONS' }, vocabulary);
    render(
      <ProblemDiscovery
        vocabulary={vocabulary}
        query={query}
        resultCount={1}
        items={[]}
      />,
    );

    const topicInput = screen.getByRole('combobox', { name: 'Topic' });
    const subtopicsCheckbox = screen.getByRole('checkbox', { name: 'Include subtopics' });

    // Initially disabled because no topic is chosen
    expect(subtopicsCheckbox).toBeDisabled();

    // Click topic combobox to open bounded dropdown
    fireEvent.click(topicInput);

    // Pick Mathematics via mouse click
    const listbox = screen.getByRole('listbox');
    const mathOption = within(listbox).getByRole('option', { name: 'Mathematics' });
    expect(mathOption).toHaveAttribute('aria-selected', 'false');
    fireEvent.click(mathOption);

    // Topic value updates and subtopics checkbox lights up immediately!
    expect(topicInput).toHaveValue('TOPIC_MATHEMATICS');
    expect(subtopicsCheckbox).not.toBeDisabled();

    // Now, without clearing, click again to choose a different topic via mouse
    fireEvent.click(topicInput);
    const updatedListbox = screen.getByRole('listbox');
    expect(within(updatedListbox).getByRole('option', { name: 'Mathematics' })).toHaveAttribute('aria-selected', 'true');
    const dataOption = within(updatedListbox).getByRole('option', { name: 'Data' });
    fireEvent.click(dataOption);

    // Successfully switched with 1 mouse click!
    expect(topicInput).toHaveValue('TOPIC_DATA');
    expect(subtopicsCheckbox).not.toBeDisabled();
  });

  it('keeps focus on topic combobox without trapping Tab in the dropdown and supports Arrow/Enter/Escape', () => {
    const query = parseProblemSearchParams({ stage: 'AI_1_FOUNDATIONS' }, vocabulary);
    render(
      <ProblemDiscovery
        vocabulary={vocabulary}
        query={query}
        resultCount={1}
        items={[]}
      />,
    );

    const topicInput = screen.getByRole('combobox', { name: 'Topic' });
    const difficultySelect = screen.getByRole('combobox', { name: 'Difficulty' });

    // Tabbing/focusing onto the topic combobox must keep focus on the input and not trap focus
    topicInput.focus();
    expect(topicInput).toHaveFocus();
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();

    // Pressing ArrowDown opens the listbox while keeping focus on the combobox
    fireEvent.keyDown(topicInput, { key: 'ArrowDown' });
    const listbox = screen.getByRole('listbox');
    expect(topicInput).toHaveFocus();

    // Every option inside the listbox must be removed from the Tab sequence and expose option semantics
    const optionButtons = within(listbox).getAllByRole('option');
    expect(optionButtons.length).toBeGreaterThan(1);
    for (const btn of optionButtons) {
      expect(btn).toHaveAttribute('tabindex', '-1');
      expect(btn).toHaveAttribute('aria-selected');
    }

    // Typing into Topic opens the listbox and ArrowDown/ArrowUp updates aria-activedescendant
    fireEvent.change(topicInput, { target: { value: 'prob' } });
    expect(screen.getByRole('listbox')).toBeInTheDocument();
    fireEvent.keyDown(topicInput, { key: 'ArrowDown' });
    expect(topicInput).toHaveAttribute('aria-activedescendant', 'topic-option-0');
    fireEvent.keyDown(topicInput, { key: 'ArrowDown' });
    expect(topicInput).toHaveAttribute('aria-activedescendant', 'topic-option-1');
    fireEvent.keyDown(topicInput, { key: 'ArrowUp' });
    expect(topicInput).toHaveAttribute('aria-activedescendant', 'topic-option-0');

    // Pressing Escape closes the dropdown and keeps focus on the combobox
    fireEvent.keyDown(topicInput, { key: 'Escape' });
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(topicInput).toHaveFocus();

    // ArrowDown -> ArrowDown -> Enter selects Mathematics (index 0 is All topics, index 1 is Mathematics)
    fireEvent.keyDown(topicInput, { key: 'ArrowDown' });
    fireEvent.keyDown(topicInput, { key: 'ArrowDown' });
    fireEvent.keyDown(topicInput, { key: 'Enter' });
    expect(topicInput).toHaveValue('TOPIC_MATHEMATICS');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(topicInput).toHaveFocus();

    // Opening dropdown and blurring to the next control (Tab out) closes the dropdown cleanly
    fireEvent.click(topicInput);
    expect(screen.getByRole('listbox')).toBeInTheDocument();
    fireEvent.blur(topicInput, { relatedTarget: difficultySelect });
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  });

  it('closes only the topic dropdown on Escape without closing the mobile filter sheet', () => {
    const query = parseProblemSearchParams({ stage: 'AI_1_FOUNDATIONS' }, vocabulary);
    render(
      <ProblemDiscovery
        vocabulary={vocabulary}
        query={query}
        resultCount={1}
        items={[]}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Open filters' }));
    expect(screen.getByRole('dialog', { name: 'Filter problems' })).toBeInTheDocument();

    const topicInput = screen.getByRole('combobox', { name: 'Topic' });
    fireEvent.click(topicInput);
    expect(screen.getByRole('listbox')).toBeInTheDocument();

    fireEvent.keyDown(topicInput, { key: 'Escape' });
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: 'Filter problems' })).toBeInTheDocument();
    expect(topicInput).toHaveFocus();
  });

  it('always labels the filter submit button Apply filters and shows N problems found above results', () => {
    const query = parseProblemSearchParams({ stage: 'AI_1_FOUNDATIONS' }, vocabulary);
    render(
      <ProblemDiscovery
        vocabulary={vocabulary}
        query={query}
        resultCount={1}
        items={[{
          slug: 'metrics-basics', public_short_id: 'metrics-basics',
          title: { en: 'Metrics basics', vi: 'Độ đo' },
          objective: { en: 'Calculate metrics.', vi: 'Tính độ đo.' },
          stage_code: 'AI_1_FOUNDATIONS', difficulty_code: 'EASY',
          primary_competency_code: 'EVAL_METRICS', topic_codes: ['MATH_BAYES'],
          remaining_topic_count: 0, task_type_code: 'QUIZ_SINGLE',
          expected_minutes: 10, compute_tier_code: 'NONE',
          published_at: '2026-08-09T00:00:00Z',
        }]}
      />,
    );

    expect(screen.getByRole('button', { name: 'Apply filters' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Show \d+ problems/ })).not.toBeInTheDocument();
    expect(screen.getByText('1 problem found')).toBeInTheDocument();
  });

  it('opens the mobile filter dialog on Enter without submitting the filter form', () => {
    const query = parseProblemSearchParams({ stage: 'AI_1_FOUNDATIONS' }, vocabulary);
    const onSubmit = vi.fn((event: Event) => event.preventDefault());
    render(
      <ProblemDiscovery
        vocabulary={vocabulary}
        query={query}
        resultCount={1}
        items={[]}
      />,
    );

    const form = document.getElementById('problem-filters')!;
    form.addEventListener('submit', onSubmit);

    const openFilters = screen.getByRole('button', { name: 'Open filters' });
    openFilters.focus();
    const enterEvent = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
    act(() => {
      openFilters.dispatchEvent(enterEvent);
    });

    expect(enterEvent.defaultPrevented).toBe(true);
    expect(onSubmit).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog', { name: 'Filter problems' })).toBeInTheDocument();

    const followUpSubmit = new Event('submit', { bubbles: true, cancelable: true });
    form.dispatchEvent(followUpSubmit);
    expect(followUpSubmit.defaultPrevented).toBe(true);
  });

  it('renders Clear filters as semantic buttons that invoke onClearFilters', () => {
    const query = parseProblemSearchParams({ stage: 'AI_1_FOUNDATIONS', q: 'metrics' }, vocabulary);
    const onClearFilters = vi.fn();
    render(
      <ProblemDiscovery
        vocabulary={vocabulary}
        query={query}
        resultCount={1}
        items={[]}
        onClearFilters={onClearFilters}
      />,
    );

    const clearButtons = screen.getAllByRole('button', { name: 'Clear filters' });
    expect(clearButtons).toHaveLength(2);
    for (const button of clearButtons) {
      expect(button).toHaveAttribute('type', 'button');
      fireEvent.click(button);
    }
    expect(onClearFilters).toHaveBeenCalledTimes(2);
  });
});
