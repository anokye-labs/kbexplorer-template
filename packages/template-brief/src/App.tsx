import { useMemo, useState } from 'react';
import type { KBGraph } from '@anokye-labs/kbexplorer-core';
import {
  buildBriefItems,
  filterBriefItems,
  getBriefStats,
  resolvePresentationState,
  type BriefFilter,
  type BriefItem,
  type BriefRepository,
} from './briefing-model';
import { templateDescriptor } from './template';
import './App.css';

interface AppProps {
  graph?: KBGraph | null;
  repository?: BriefRepository | null;
  status?: 'loading' | 'ready' | 'error';
  errorMessage?: string;
  onRetry?: () => void;
}

const filters: { id: BriefFilter; label: string }[] = [
  { id: 'all', label: 'All signals' },
  { id: 'blocked', label: 'Blocked' },
  { id: 'open', label: 'Open work' },
  { id: 'evidence', label: 'Evidence' },
  { id: 'closed', label: 'Closed' },
];
const SIGNAL_PAGE_SIZE = 40;

function getSourceRef(item: BriefItem): string {
  if (item.sourceNumber) return `#${item.sourceNumber}`;
  if (item.sourcePath) return item.sourcePath;
  return item.kind;
}

function LoadingView() {
  return (
    <main className="brief-state" id="main-content" aria-busy="true">
      <p className="eyebrow">Execution briefing</p>
      <h1>Preparing your readout</h1>
      <p className="state-copy">Loading the latest signals and their source evidence.</p>
      <div className="loading-lines" role="status" aria-label="Loading briefing">
        <span />
        <span />
        <span />
      </div>
    </main>
  );
}

function EmptyView({ onRetry }: { onRetry?: () => void }) {
  return (
    <main className="brief-state" id="main-content">
      <p className="eyebrow">Execution briefing</p>
      <h1>No work to brief yet</h1>
      <p className="state-copy">This source has no briefing items.</p>
      {onRetry ? (
        <button className="button button-primary" type="button" onClick={onRetry}>Try again</button>
      ) : null}
    </main>
  );
}

function ErrorView({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <main className="brief-state" id="main-content">
      <p className="eyebrow">Source unavailable</p>
      <h1>The briefing could not load</h1>
      <p className="state-copy" role="alert">{message}</p>
      <div className="state-actions">
        {onRetry ? (
          <button className="button button-primary" type="button" onClick={onRetry}>Try again</button>
        ) : null}
      </div>
    </main>
  );
}

function StatCard({ label, value, detail }: { label: string; value: number; detail: string }) {
  return (
    <div className="stat-card">
      <span className="stat-value">{value.toString().padStart(2, '0')}</span>
      <span className="stat-label">{label}</span>
      <span className="stat-detail">{detail}</span>
    </div>
  );
}

function SignalCard({
  item,
  selected,
  onSelect,
}: {
  item: BriefItem;
  selected: boolean;
  onSelect: () => void;
}) {
  return (
    <li className="signal-row">
      <button
        className={`signal-card${selected ? ' is-selected' : ''}`}
        type="button"
        aria-pressed={selected}
        onClick={onSelect}
      >
        <span className="signal-topline">
          <span className="signal-kind">{item.kind} <span aria-hidden="true">/</span> {getSourceRef(item)}</span>
          <span className={`status-tag status-${item.statusGroup}`}>{item.statusLabel}</span>
        </span>
        <span className="signal-title">{item.title}</span>
        <span className="signal-summary">{item.summary || 'Open the source record to review its supporting context.'}</span>
        <span className="signal-foot">
          <span>{item.blockedBy.length ? `${item.blockedBy.length} dependency` : item.relatedIds.length ? `${item.relatedIds.length} linked records` : 'Source record'}</span>
          <span className="signal-arrow" aria-hidden="true">↗</span>
        </span>
      </button>
    </li>
  );
}

function EvidencePanel({
  item,
  items,
  onSelect,
}: {
  item: BriefItem | null;
  items: BriefItem[];
  onSelect: (id: string) => void;
}) {
  if (!item) {
    return (
      <aside className="evidence-panel" id="evidence-panel" aria-label="Evidence and follow-up">
        <p className="eyebrow">Evidence & follow-up</p>
        <h2>Select a signal</h2>
        <p className="panel-copy">Choose an item from the stream to see its rationale, relationships, and source context.</p>
      </aside>
    );
  }

  const connections = item.relatedIds
    .map(id => {
      const related = items.find(candidate => candidate.id === id);
      if (!related) return null;
      const relation = item.blockedBy.includes(id)
        ? 'Blocked by'
        : item.blocks.includes(id)
          ? 'Unblocks'
          : 'Related';
      return { related, relation };
    })
    .filter((entry): entry is { related: BriefItem; relation: string } => entry !== null);

  return (
    <aside className="evidence-panel" id="evidence-panel" aria-label="Evidence and follow-up" aria-live="polite">
      <div className="panel-heading">
        <p className="eyebrow">Evidence & follow-up</p>
        <span className="evidence-index">{item.kind} · {getSourceRef(item)}</span>
      </div>
      <h2>{item.title}</h2>
      <p className="panel-summary">{item.summary || 'No summary is available in this source record.'}</p>

      <div className="evidence-block">
        <h3>Current read</h3>
        <p>{item.statusGroup === 'blocked'
          ? 'This open item has an explicit blocking relationship. Review the dependency before treating it as ready.'
          : item.statusGroup === 'open'
            ? 'This item is open and has no incoming blocking relationship in the current graph.'
            : 'This record is supporting evidence for the current briefing.'}</p>
      </div>

      <div className="evidence-block">
        <h3>Connected records <span className="count-pill">{connections.length}</span></h3>
        {connections.length ? (
          <ul className="connection-list">
            {connections.map(({ related, relation }) => (
              <li key={related.id}>
                <button className="connection-button" type="button" onClick={() => onSelect(related.id)}>
                  <span className="connection-relation">{relation}</span>
                  <span className="connection-title">{related.title}</span>
                  <span className="connection-ref">{related.kind} · {getSourceRef(related)}</span>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted-copy">No connected records are available for this item.</p>
        )}
      </div>

      <div className="source-note" id="evidence">
        <span className="source-mark" aria-hidden="true">↳</span>
        <span><strong>Source of record</strong><br />{getSourceRef(item)} · {item.kind}</span>
      </div>
    </aside>
  );
}

export function App({
  graph,
  repository,
  status = 'ready',
  errorMessage = 'Check the source connection, then retry. Your place in the briefing will be preserved.',
  onRetry,
}: AppProps = {}) {
  const currentGraph = graph;
  const viewState = resolvePresentationState(currentGraph, status);
  const items = useMemo(() => currentGraph ? buildBriefItems(currentGraph) : [], [currentGraph]);
  const stats = getBriefStats(items);
  const [filter, setFilter] = useState<BriefFilter>('all');
  const [query, setQuery] = useState('');
  const [visibleCount, setVisibleCount] = useState(SIGNAL_PAGE_SIZE);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const filteredItems = filterBriefItems(items, filter, query);
  const selectedItem = items.find(item => item.id === selectedId) ?? filteredItems[0] ?? null;

  if (viewState === 'loading') return <LoadingView />;
  if (viewState === 'error') return <ErrorView message={errorMessage} onRetry={onRetry} />;
  if (viewState === 'empty') return <EmptyView onRetry={onRetry} />;

  const leadItem = items.find(item => item.statusGroup === 'blocked') ?? items.find(item => item.statusGroup === 'open');

  return (
    <div className="brief-app">
      <a className="skip-link" href="#main-content">Skip to briefing</a>
      <header className="topbar">
        <a className="brand-lockup" href="#overview">
          <span className="brand-mark" aria-hidden="true">EB</span>
          <span className="brand-name">Execution<br />Briefing</span>
        </a>
        <div className="topbar-context">
          <span className="context-kicker">Repository readout</span>
          {repository ? (
            <span className="context-name">{repository.owner} <span aria-hidden="true">/</span> {repository.repo}</span>
          ) : null}
        </div>
        <nav className="top-nav" aria-label="Briefing navigation">
          <a href="#overview">Overview</a>
          <a href="#signals">Decision stream</a>
          <a href="#evidence">Evidence</a>
        </nav>
        <span className="fixture-badge"><span aria-hidden="true" /> Repository snapshot</span>
      </header>

      <main className="brief-content" id="main-content">
        <section className="brief-intro" id="overview" aria-labelledby="page-title">
          <div className="intro-copy">
            <p className="eyebrow"><span className="eyebrow-rule" /> Executive readout <span className="eyebrow-divider">/</span> current signals</p>
            <h1 id="page-title">{templateDescriptor.title}<span className="title-period">.</span></h1>
            <p className="intro-summary">{templateDescriptor.summary}</p>
            <a className="intro-link" href="#signals">Read the priority stream <span aria-hidden="true">↓</span></a>
          </div>

          <div className="lead-card">
            <div className="lead-card-heading">
              <span className="signal-overline"><span className="signal-dot" /> Signal to watch</span>
              <span className="lead-index">01 / {leadItem ? leadItem.statusGroup.toUpperCase() : 'CLEAR'}</span>
            </div>
            {leadItem ? (
              <>
                <h2>{leadItem.title}</h2>
                <p>{leadItem.statusGroup === 'blocked'
                  ? `This open item is waiting on ${leadItem.blockedBy.length} explicit dependenc${leadItem.blockedBy.length === 1 ? 'y' : 'ies'}. Review the upstream record before handoff.`
                  : 'This item is open in the current graph. Review its source record and connected evidence before handoff.'}</p>
                <button
                  className="lead-action"
                  type="button"
                  aria-controls="evidence-panel"
                  onClick={() => setSelectedId(leadItem.id)}
                >
                  Review this signal <span aria-hidden="true">↗</span>
                </button>
              </>
            ) : (
              <>
                <h2>No priority signal</h2>
                <p>There are no open items in this graph. Use the evidence stream to explore its source records.</p>
                <a className="lead-action" href="#signals">Browse evidence <span aria-hidden="true">↗</span></a>
              </>
            )}
          </div>
        </section>

        <section className="stats-strip" aria-label="Briefing summary">
          <StatCard label="Open work" value={stats.open} detail="issue & pull request records" />
          <StatCard label="Blocked" value={stats.blocked} detail="explicit incoming dependencies" />
          <StatCard label="Evidence" value={stats.evidence} detail="docs, repository & source" />
          <StatCard label="Closed" value={stats.closed} detail="completed source records" />
          <div className="summary-note">
            <span className="summary-note-mark" aria-hidden="true">✳</span>
            <p>Signals are ranked by explicit blockers first; no priority or status is inferred beyond the source graph.</p>
          </div>
        </section>

        <div className="workspace-grid">
          <section className="signal-workspace" id="signals" aria-labelledby="signals-title">
            <div className="section-heading">
              <div>
                <p className="eyebrow">01 <span className="eyebrow-divider">/</span> Decision audit</p>
                <h2 id="signals-title">Priority stream</h2>
              </div>
              <span className="stream-count">{filteredItems.length.toString().padStart(2, '0')} <span>items</span></span>
            </div>

            <div className="stream-tools">
              <label className="search-control">
                <span className="search-icon" aria-hidden="true">⌕</span>
                <span className="visually-hidden">Search signals and evidence</span>
                <input
                  type="search"
                  aria-label="Search signals and evidence"
                  placeholder="Search signals, issues, or docs"
                  value={query}
                  onChange={event => { setQuery(event.target.value); setVisibleCount(SIGNAL_PAGE_SIZE); }}
                />
                <kbd aria-hidden="true">/</kbd>
              </label>
              <div className="filter-list" role="group" aria-label="Filter signals">
                {filters.map(option => (
                  <button
                    className={`filter-button${filter === option.id ? ' is-active' : ''}`}
                    type="button"
                    aria-pressed={filter === option.id}
                    key={option.id}
                    onClick={() => { setFilter(option.id); setVisibleCount(SIGNAL_PAGE_SIZE); }}
                  >
                    {option.label}
                    {option.id === 'blocked' ? <span className="filter-count">{stats.blocked}</span> : null}
                  </button>
                ))}
              </div>
            </div>

            {filteredItems.length ? (
              <>
                <ol className="signal-list">
                  {filteredItems.slice(0, visibleCount).map(item => (
                    <SignalCard
                      key={item.id}
                      item={item}
                      selected={selectedItem?.id === item.id}
                      onSelect={() => setSelectedId(item.id)}
                    />
                  ))}
                </ol>
                {visibleCount < filteredItems.length ? (
                  <button className="button show-more-signals" type="button" onClick={() => setVisibleCount(count => count + SIGNAL_PAGE_SIZE)}>
                    Show more signals
                  </button>
                ) : null}
              </>
            ) : (
              <div className="no-results" role="status">
                <span className="no-results-mark" aria-hidden="true">∅</span>
                <h3>No signals match this view</h3>
                <p>Try a shorter search or return to all signals.</p>
                <button className="text-button" type="button" onClick={() => { setQuery(''); setFilter('all'); }}>
                  Clear filters
                </button>
              </div>
            )}
          </section>

          <EvidencePanel
            item={selectedItem}
            items={items}
            onSelect={setSelectedId}
          />
        </div>
        <footer className="brief-footer">
          <span>{templateDescriptor.title}</span>
          <span>Presentation only <span aria-hidden="true">·</span> graph-owned status & dependencies</span>
        </footer>
      </main>
    </div>
  );
}
