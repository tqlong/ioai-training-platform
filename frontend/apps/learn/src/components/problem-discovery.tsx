'use client';

import type { PublicProblemList, PublicProblemQuery } from '@ioai/api-client';
import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';

import {
  LearningGuidance,
  type StarterRecommendation,
} from './learning-guidance';
import { ProblemResultsTable } from './problem-results-table';
import { browserProgressAdapter, type LearnerProgress } from '../learner-progress';


export type VocabularyOption = { code: string; label: string };
export type StageOption = VocabularyOption & {
  available: boolean;
  availabilityMessage: string;
};
export type TopicOption = VocabularyOption & { parentCode: string | null };
export type ProblemVocabulary = {
  stages: StageOption[];
  topics: TopicOption[];
  competencies: VocabularyOption[];
  difficulties: VocabularyOption[];
  taskTypes: VocabularyOption[];
  computeTiers: VocabularyOption[];
};
type ProblemDiscoveryProps = {
  vocabulary: ProblemVocabulary;
  query: PublicProblemQuery;
  resultCount: number;
  items: PublicProblemList['items'];
  starter?: StarterRecommendation;
};

export function ProblemDiscovery({
  vocabulary,
  query,
  resultCount,
  items,
  starter,
}: ProblemDiscoveryProps) {
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [progress, setProgress] = useState<LearnerProgress['problems']>({});
  const [storageUnavailable, setStorageUnavailable] = useState(false);
  const [selectedTopic, setSelectedTopic] = useState(query.topic ?? '');
  const [topicDropdownOpen, setTopicDropdownOpen] = useState(false);
  const [topicSearch, setTopicSearch] = useState('');
  const openFiltersButton = useRef<HTMLButtonElement>(null);
  const firstFilter = useRef<HTMLInputElement>(null);
  const moreFiltersRef = useRef<HTMLDetailsElement>(null);
  const topicPickerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setSelectedTopic(query.topic ?? '');
  }, [query.topic]);

  useEffect(() => {
    if (!topicDropdownOpen) return;
    const handleClickOutside = (event: MouseEvent) => {
      if (topicPickerRef.current && !topicPickerRef.current.contains(event.target as Node)) {
        setTopicDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [topicDropdownOpen]);

  const closeFilters = () => {
    setFiltersOpen(false);
    if (moreFiltersRef.current) {
      moreFiltersRef.current.open = false;
    }
    setTopicDropdownOpen(false);
    openFiltersButton.current?.focus();
  };

  const handleSheetKeyDown = (event: ReactKeyboardEvent<HTMLFormElement>) => {
    if (!filtersOpen) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      closeFilters();
      return;
    }
    if (event.key === 'Tab') {
      const container = event.currentTarget;
      const controls = Array.from(
        container.querySelectorAll<HTMLElement>(
          'button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), a[href], summary'
        )
      ).filter((el) => el.tabIndex !== -1 && !el.hasAttribute('disabled'));
      if (!controls.length) return;
      const first = controls[0]!;
      const last = controls[controls.length - 1]!;
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }
  };

  useEffect(() => {
    if (filtersOpen) firstFilter.current?.focus();
  }, [filtersOpen]);
  useEffect(() => {
    const adapter = browserProgressAdapter();
    if (!adapter) return setStorageUnavailable(true);
    const restored = adapter.read();
    setProgress(restored.state.problems);
    setStorageUnavailable(!restored.available);
    const update = (event: Event) => {
      const state = (event as CustomEvent<LearnerProgress>).detail;
      setProgress(state.problems);
    };
    window.addEventListener('ioai-progress', update);
    return () => window.removeEventListener('ioai-progress', update);
  }, []);
  const queryParams = toSearchParams(query);
  const families = vocabulary.topics.filter((item) => item.parentCode === null);
  const activeFilters = activeFilterEntries(query, vocabulary);
  const labels = Object.fromEntries([
    ...vocabulary.stages,
    ...vocabulary.topics,
    ...vocabulary.competencies,
    ...vocabulary.difficulties,
    ...vocabulary.taskTypes,
    ...vocabulary.computeTiers,
  ].map((item) => [item.code, item.label]));

  const pageSize = query.pageSize ?? 25;
  const totalPages = Math.ceil(resultCount / pageSize);
  const currentPage = query.page ?? 1;

  const filteredTopics = vocabulary.topics.filter((topic) => {
    if (!topicSearch.trim()) return true;
    const term = topicSearch.toLowerCase().trim();
    const path = topicPath(topic, vocabulary.topics).toLowerCase();
    return topic.code.toLowerCase().includes(term) || topic.label.toLowerCase().includes(term) || path.includes(term);
  });

  return (
    <section className="problem-library" aria-labelledby="problems-heading">
      <div className="library-heading">
        <div>
          <p className="eyebrow">Practice library</p>
          <h1 id="problems-heading">Problems</h1>
          <p>Choose your stage, find focused practice, and keep moving.</p>
        </div>
        <p className="result-count" aria-live="polite">{resultCount} problems</p>
      </div>

      <div className="stage-selector" role="group" aria-label="Choose pathway stage">
        {vocabulary.stages.map((stage) => stage.available ? (
          <a
            key={stage.code}
            className={stage.code === query.stage ? 'stage active' : 'stage'}
            aria-current={stage.code === query.stage ? 'true' : undefined}
            href={withParameter(queryParams, 'stage', stage.code)}
          >
            {stage.label}
          </a>
        ) : (
          <button
            key={stage.code}
            className="stage unavailable"
            type="button"
            disabled
            title={stage.availabilityMessage}
          >
            {stage.label}<span>Coming next</span>
          </button>
        ))}
      </div>
      {storageUnavailable ? <p className="storage-notice" role="status">Progress is temporary because storage is unavailable on this device. Browsing and solving still work.</p> : null}

      {starter ? (
        <LearningGuidance
          starter={starter}
          labels={labels}
        />
      ) : null}

      <button
        className="open-filters"
        type="button"
        ref={openFiltersButton}
        aria-expanded={filtersOpen}
        aria-controls="problem-filters"
        onClick={() => setFiltersOpen(true)}
      >Open filters</button>
      <form
        id="problem-filters"
        className={filtersOpen ? 'filter-bar filter-sheet-open' : 'filter-bar'}
        role={filtersOpen ? 'dialog' : 'search'}
        aria-modal={filtersOpen ? 'true' : undefined}
        aria-labelledby={filtersOpen ? 'filter-sheet-title' : undefined}
        onKeyDown={handleSheetKeyDown}
        action="/problems"
        method="get"
      >
        <div className="filter-sheet-heading">
          <strong id="filter-sheet-title">Filter problems</strong>
          <button
            type="button"
            aria-label="Close filters"
            onClick={closeFilters}
          >Close</button>
        </div>
        <input type="hidden" name="stage" value={query.stage} />
        <label className="search-field">
          <span>Search problems</span>
          <input
            ref={firstFilter}
            type="search"
            name="q"
            defaultValue={query.search}
            placeholder="Titles, objectives, topics…"
          />
        </label>
        <div className="topic-picker-container" ref={topicPickerRef}>
          <label htmlFor="topic-select">
            <span>Topic</span>
          </label>
          <div className="topic-input-wrap">
            <input
              id="topic-select"
              name="topic"
              role="combobox"
              aria-expanded={topicDropdownOpen}
              aria-haspopup="listbox"
              value={selectedTopic}
              onChange={(e) => {
                setSelectedTopic(e.target.value);
                setTopicSearch(e.target.value);
                setTopicDropdownOpen(true);
              }}
              onClick={() => {
                setTopicSearch('');
                setTopicDropdownOpen(true);
              }}
              onFocus={(e) => {
                e.target.select();
                setTopicSearch('');
                setTopicDropdownOpen(true);
              }}
              placeholder="Search topic hierarchy"
              autoComplete="off"
            />
            {selectedTopic ? (
              <button
                type="button"
                className="topic-clear-btn"
                aria-label="Clear topic selection"
                onClick={() => {
                  setSelectedTopic('');
                  setTopicSearch('');
                }}
              >
                ×
              </button>
            ) : null}
          </div>
          {topicDropdownOpen ? (
            <div className="topic-picker-dropdown" role="dialog" aria-label="Topic hierarchy">
              <div className="topic-dropdown-search">
                <input
                  type="search"
                  placeholder="Filter topics…"
                  value={topicSearch}
                  onChange={(e) => setTopicSearch(e.target.value)}
                  autoFocus
                />
              </div>
              <div className="topic-dropdown-list" role="listbox">
                <button
                  type="button"
                  className={!selectedTopic ? 'topic-item active' : 'topic-item'}
                  onClick={() => {
                    setSelectedTopic('');
                    setTopicSearch('');
                    setTopicDropdownOpen(false);
                  }}
                >
                  All topics
                </button>
                {filteredTopics.map((topic) => {
                  const path = topicPath(topic, vocabulary.topics);
                  const isSelected = selectedTopic === topic.code;
                  return (
                    <button
                      key={topic.code}
                      type="button"
                      className={isSelected ? 'topic-item active' : 'topic-item'}
                      onClick={() => {
                        setSelectedTopic(topic.code);
                        setTopicSearch('');
                        setTopicDropdownOpen(false);
                      }}
                    >
                      <span>{path}</span>
                      {isSelected ? <span className="check" aria-hidden="true">✓</span> : null}
                    </button>
                  );
                })}
              </div>
            </div>
          ) : null}
        </div>
        <label>
          <span>Difficulty</span>
          <select name="difficulty" defaultValue={query.difficulty ?? ''}>
            <option value="">All difficulties</option>
            {vocabulary.difficulties.map(option)}
          </select>
        </label>
        <label>
          <span>Type</span>
          <select name="task_type" defaultValue={query.taskType ?? ''}>
            <option value="">All types</option>
            {vocabulary.taskTypes.map(option)}
          </select>
        </label>
        <details ref={moreFiltersRef}>
          <summary>More filters</summary>
          <div className="more-filters">
            <label>
              <span>Primary competency</span>
              <select name="competency" defaultValue={query.competency ?? ''}>
                <option value="">All competencies</option>
                {vocabulary.competencies.map(option)}
              </select>
            </label>
            <label>
              <span>Compute tier</span>
              <select name="compute_tier" defaultValue={query.computeTier ?? ''}>
                <option value="">All compute tiers</option>
                {vocabulary.computeTiers.map(option)}
              </select>
            </label>
            <label>
              <span>Minimum minutes</span>
              <input
                type="number"
                name="expected_minutes_min"
                min="1"
                defaultValue={query.expectedMinutesMin}
              />
            </label>
            <label>
              <span>Maximum minutes</span>
              <input
                type="number"
                name="expected_minutes_max"
                min="1"
                defaultValue={query.expectedMinutesMax}
              />
            </label>
            <label>
              <span>Sort</span>
              <select name="sort" defaultValue={query.sort}>
                <option value="EDITORIAL">Learning path</option>
                <option value="NEWEST">Newest</option>
                <option value="EXPECTED_TIME">Expected time</option>
                <option value="TITLE">Title</option>
              </select>
            </label>
            <button
              type="button"
              className="collapse-more-filters"
              onClick={() => {
                if (moreFiltersRef.current) moreFiltersRef.current.open = false;
              }}
            >
              Collapse extra filters
            </button>
          </div>
        </details>
        <label className="checkbox-field">
          <input
            type="checkbox"
            name="include_subtopics"
            value="true"
            defaultChecked={query.includeSubtopics}
            disabled={!selectedTopic.trim()}
          />
          <span>Include subtopics</span>
        </label>
        <button className="apply-filters" type="submit">Show {resultCount} problems</button>
        <a className="clear-filters" href="/problems">Clear filters</a>
      </form>

      <ul className="active-filters" aria-label="Active filters">
        {activeFilters.map(([key, label]) => (
          <li key={key}>
            <a
              href={withoutParameter(queryParams, key)}
              aria-label={`Remove ${filterName(key)}: ${label}`}
            >
              {label}<span aria-hidden="true"> ×</span>
            </a>
          </li>
        ))}
      </ul>

      <ul className="topic-shortcuts" aria-label="Topic family shortcuts">
        {families.map((topic) => (
          <li key={topic.code}>
            <a href={withParameter(queryParams, 'topic', topic.code)}>{topic.label}</a>
          </li>
        ))}
      </ul>

      <div className="results-placeholder" aria-label="Published problem results">
        {items.length ? (
          <>
            <ProblemResultsTable
              items={items}
              labels={labels}
              returnUrl={queryParams.size ? `/problems?${queryParams}` : '/problems'}
              progress={progress}
            />
            {totalPages > 1 ? (
              <nav className="pagination" aria-label="Pagination">
                {currentPage > 1 ? (
                  <a
                    className="pagination-prev"
                    href={withParameter(queryParams, 'page', String(currentPage - 1))}
                    aria-label="Previous page"
                  >
                    Previous
                  </a>
                ) : (
                  <span className="pagination-prev disabled" aria-disabled="true">Previous</span>
                )}
                <span className="pagination-pages" aria-label="Page list">
                  {Array.from({ length: totalPages }, (_, i) => i + 1).map((pageNum) => (
                    pageNum === currentPage ? (
                      <span key={pageNum} className="pagination-page active" aria-current="page">
                        {pageNum}
                      </span>
                    ) : (
                      <a
                        key={pageNum}
                        className="pagination-page"
                        href={withParameter(queryParams, 'page', String(pageNum))}
                        aria-label={`Page ${pageNum}`}
                      >
                        {pageNum}
                      </a>
                    )
                  ))}
                </span>
                {currentPage < totalPages ? (
                  <a
                    className="pagination-next"
                    href={withParameter(queryParams, 'page', String(currentPage + 1))}
                    aria-label="Next page"
                  >
                    Next
                  </a>
                ) : (
                  <span className="pagination-next disabled" aria-disabled="true">Next</span>
                )}
              </nav>
            ) : null}
          </>
        ) : (
          <div className="empty-results" role="status" aria-label="No matching problems">
            <h2>No published problems match</h2>
            <p>Active filters: {activeFilters.length
              ? activeFilters.map(([key, value]) => `${filterName(key)}: ${value}`).join('; ')
              : 'none'}.</p>
            <a className="apply-filters" href="/problems">Clear filters</a>
          </div>
        )}
      </div>
    </section>
  );
}

const option = (item: VocabularyOption) => (
  <option key={item.code} value={item.code}>{item.label}</option>
);

const topicPath = (topic: TopicOption, topics: TopicOption[]): string => {
  const byCode = new Map(topics.map((item) => [item.code, item]));
  const labels = [topic.label];
  let parent = topic.parentCode ? byCode.get(topic.parentCode) : undefined;
  while (parent) {
    labels.unshift(parent.label);
    parent = parent.parentCode ? byCode.get(parent.parentCode) : undefined;
  }
  return labels.join(' › ');
};

const toSearchParams = (query: PublicProblemQuery): URLSearchParams => {
  const parameters = new URLSearchParams();
  const values: Array<[string, string | number | boolean | undefined]> = [
    ['stage', query.stage], ['q', query.search], ['competency', query.competency],
    ['topic', query.topic], ['include_subtopics', query.includeSubtopics || undefined],
    ['difficulty', query.difficulty], ['task_type', query.taskType],
    ['compute_tier', query.computeTier],
    ['expected_minutes_min', query.expectedMinutesMin],
    ['expected_minutes_max', query.expectedMinutesMax],
    ['sort', query.sort === 'EDITORIAL' ? undefined : query.sort],
    ['page', query.page === 1 ? undefined : query.page],
    ['page_size', query.pageSize === 25 ? undefined : query.pageSize],
  ];
  for (const [key, value] of values) {
    if (value !== undefined) parameters.set(key, String(value));
  }
  return parameters;
};

const withParameter = (
  current: URLSearchParams,
  key: string,
  value: string,
): string => {
  const next = new URLSearchParams(current);
  if (key === 'page') {
    if (value === '1') next.delete('page');
    else next.set('page', value);
  } else {
    next.set(key, value);
    next.delete('page');
  }
  const suffix = next.toString();
  return suffix ? `/problems?${suffix}` : '/problems';
};

const withoutParameter = (current: URLSearchParams, key: string): string => {
  const next = new URLSearchParams(current);
  next.delete(key);
  if (key === 'topic') next.delete('include_subtopics');
  next.delete('page');
  const suffix = next.toString();
  return suffix ? `/problems?${suffix}` : '/problems';
};

const activeFilterEntries = (
  query: PublicProblemQuery,
  vocabulary: ProblemVocabulary,
): Array<[string, string]> => {
  const labels = new Map([
    ...vocabulary.stages, ...vocabulary.topics, ...vocabulary.competencies,
    ...vocabulary.difficulties, ...vocabulary.taskTypes, ...vocabulary.computeTiers,
  ].map((item) => [item.code, item.label]));
  return [
    query.search ? ['q', query.search] : undefined,
    query.topic ? ['topic', labels.get(query.topic) ?? query.topic] : undefined,
    query.difficulty ? ['difficulty', labels.get(query.difficulty) ?? query.difficulty] : undefined,
    query.taskType ? ['task_type', labels.get(query.taskType) ?? query.taskType] : undefined,
    query.competency ? ['competency', labels.get(query.competency) ?? query.competency] : undefined,
    query.computeTier ? ['compute_tier', labels.get(query.computeTier) ?? query.computeTier] : undefined,
    query.expectedMinutesMin ? ['expected_minutes_min', `At least ${query.expectedMinutesMin} min`] : undefined,
    query.expectedMinutesMax ? ['expected_minutes_max', `At most ${query.expectedMinutesMax} min`] : undefined,
  ].filter((item): item is [string, string] => item !== undefined);
};

const filterName = (key: string): string => ({
  q: 'search', topic: 'topic', difficulty: 'difficulty', task_type: 'type',
  competency: 'competency', compute_tier: 'compute tier',
  expected_minutes_min: 'minimum time', expected_minutes_max: 'maximum time',
})[key] ?? key;
