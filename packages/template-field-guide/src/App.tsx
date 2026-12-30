import { useEffect, useRef, useState, type MouseEvent } from 'react';
import type { KBNode } from '@anokye-labs/kbexplorer-core';
import { buildGuideChapters, filterChapters, findChapter, relatedNodes, supportingNodes, topicText, type GuideState } from './guide';
import { templateDescriptor } from './template';

interface AppProps {
  state?: GuideState;
  onRetry?: () => void;
}

export function App({ state = { status: 'unavailable' }, onRetry }: AppProps) {
  const [chapterId, setChapterId] = useState<string | null>(null);
  const [nodeId, setNodeId] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [navigation, setNavigation] = useState(0);
  const [history, setHistory] = useState<{ chapterId: string | null; nodeId: string | null; query: string }[]>([]);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const retryFocusPending = useRef(false);
  const retryLoadingHeading = useRef<HTMLHeadingElement | null>(null);

  useEffect(() => {
    if (navigation > 0) headingRef.current?.focus();
  }, [navigation]);

  useEffect(() => {
    if (!retryFocusPending.current) return;
    if (state.status === 'loading') {
      headingRef.current?.focus();
      retryLoadingHeading.current = headingRef.current;
      return;
    }

    if (document.activeElement === document.body || document.activeElement === retryLoadingHeading.current) {
      headingRef.current?.focus();
    }
    retryFocusPending.current = false;
    retryLoadingHeading.current = null;
  }, [state.status]);

  const retry = (event: MouseEvent<HTMLButtonElement>) => {
    retryFocusPending.current = event.detail === 0;
    onRetry?.();
  };

  const goHome = () => {
    setChapterId(null);
    setNodeId(null);
    setQuery('');
    setHistory([]);
    setNavigation(value => value + 1);
  };
  const openChapter = (id: string) => {
    setHistory(items => [...items, { chapterId, nodeId, query }]);
    setChapterId(id);
    setNodeId(null);
    setQuery('');
    setNavigation(value => value + 1);
  };
  const openNode = (node: KBNode, chapter: string) => {
    setHistory(items => [...items, { chapterId, nodeId, query }]);
    setChapterId(chapter);
    setNodeId(node.id);
    setQuery('');
    setNavigation(value => value + 1);
  };
  const goBack = () => {
    const previous = history.at(-1);
    if (!previous) return;
    setChapterId(previous.chapterId);
    setNodeId(previous.nodeId);
    setQuery(previous.query);
    setHistory(history.slice(0, -1));
    setNavigation(value => value + 1);
  };

  const chapters = state.status === 'ready' ? state.chapters ?? buildGuideChapters(state.graph) : [];
  const graph = state.status === 'ready' ? state.graph : undefined;
  const filteredChapters = filterChapters(chapters, query);
  const matchingTopicCount = filteredChapters.reduce((count, item) => count + item.nodes.length, 0);
  const chapter = chapters.find(item => item.id === chapterId);
  const selectedNode = graph?.nodes.find(node => node.id === nodeId);
  const contextNode = selectedNode?.parent
    ? graph?.nodes.find(node => node.id === selectedNode.parent) ?? selectedNode
    : selectedNode;
  const evidence = graph && selectedNode && contextNode?.id === selectedNode.id
    ? supportingNodes(graph, selectedNode.id)
    : [];
  const evidenceIds = new Set(contextNode && graph
    ? supportingNodes(graph, contextNode.id).map(node => node.id)
    : []);
  const nextSteps = contextNode && graph
    ? relatedNodes(graph, contextNode.id)
      .filter(node => node.id !== contextNode.id && !evidenceIds.has(node.id))
    : [];

  return (
    <div className="guide">
      <a className="skip-link" href="#main-content">Skip to content</a>
      <header className="masthead">
        <button className="home-link" type="button" onClick={goHome}>{templateDescriptor.title}</button>
        <span>A place to begin, and a path to go deeper.</span>
      </header>
      <main id="main-content">
        <nav aria-label="Breadcrumb" className="breadcrumbs">
          {chapter || selectedNode
            ? <button type="button" onClick={goHome}>Guide home</button>
            : <span aria-current="page">Guide home</span>}
          {chapter && <><span aria-hidden="true"> / </span>{selectedNode
            ? <button type="button" onClick={() => openChapter(chapter.id)}>{chapter.title}</button>
            : <span aria-current="page">{chapter.title}</span>}</>}
          {selectedNode && <><span aria-hidden="true"> / </span><span aria-current="page">{selectedNode.title}</span></>}
        </nav>
        {history.length > 0 && <button className="back-link" type="button" onClick={goBack}>← Back to previous step</button>}
        {state.status === 'unavailable' && (
          <section className="intro" aria-labelledby="page-title">
            <p className="eyebrow">Your guided introduction</p>
            <h1 id="page-title" ref={headingRef} tabIndex={-1}>Find your way through the knowledge base.</h1>
            <p>Explore concepts one chapter at a time, then follow the connections that matter to you.</p>
            <div className="notice" role="status"><strong>Knowledge base not connected.</strong> The Field Guide is awaiting a browser-safe KBX data connection.</div>
          </section>
        )}
        {state.status === 'loading' && <section><h1 ref={headingRef} tabIndex={-1}>Preparing your guide</h1><p role="status">Loading knowledge base…</p></section>}
        {state.status === 'error' && (
          <section><h1 ref={headingRef} tabIndex={-1}>The guide could not be loaded</h1><p role="alert">{state.message}</p>{onRetry && <button className="primary" type="button" onClick={retry}>Try again</button>}</section>
        )}
        {state.status === 'ready' && !selectedNode && !chapter && (
          <section className="intro" aria-labelledby="page-title">
            <p className="eyebrow">Your guided introduction</p>
            <h1 id="page-title" ref={headingRef} tabIndex={-1}>Find your way through the knowledge base.</h1>
            <p>Start with a chapter, or find a topic and follow its connections at your own pace.</p>
            {chapters.length === 0 ? (
              <div className="notice" role="status"><strong>No chapters yet.</strong> {onRetry ? <button type="button" onClick={retry}>Try loading again</button> : 'Return when a guide is available.'}</div>
            ) : (
              <>
                <label htmlFor="topic-search">Find a topic</label>
                <input id="topic-search" type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder="Search topics and issues" />
                <p className="search-status" role="status" aria-live="polite">
                  {query.trim() && (matchingTopicCount === 0
                    ? 'No topics match. Try another search.'
                    : `${matchingTopicCount} ${matchingTopicCount === 1 ? 'topic' : 'topics'} found.`)}
                </p>
                <div className="chapter-list">
                  {filteredChapters.map(item => (
                    <section className="chapter-card" key={item.id}>
                      <p className="eyebrow">Chapter</p>
                      <h2>{item.title}</h2><p>{item.description}</p>
                      {!query.trim() && <button type="button" className="primary" onClick={() => openChapter(item.id)}>Explore {item.title}</button>}
                      {query.trim() && <ul>{item.nodes.map(node => <li key={node.id}><button type="button" onClick={() => openNode(node, item.id)}>{node.title}</button></li>)}</ul>}
                    </section>
                  ))}
                </div>
              </>
            )}
          </section>
        )}
        {state.status === 'ready' && chapter && !selectedNode && (
          <section>
            <p className="eyebrow">Chapter</p>
            <h1 ref={headingRef} tabIndex={-1}>{chapter.title}</h1><p>{chapter.description}</p>
            <h2>Topics in this chapter</h2>
            {chapter.nodes.length === 0 ? <p>There are no topics in this chapter yet.</p> : (
              <ul className="path-list">{chapter.nodes.map(node => <li key={node.id}><button type="button" onClick={() => openNode(node, chapter.id)}>{node.title} <span aria-hidden="true">→</span></button></li>)}</ul>
            )}
          </section>
        )}
        {state.status === 'ready' && selectedNode && (
          <article>
            <p className="eyebrow">{chapter?.title ?? 'Explore'}</p>
            <h1 ref={headingRef} tabIndex={-1}>{selectedNode.title}</h1>
            {contextNode && contextNode.id !== selectedNode.id && (
              <p className="concept-context">Supporting detail for {contextNode.title}.</p>
            )}
            <div className="reading">{topicText(selectedNode)}</div>
            {evidence.length > 0 && (
              <section><h2>Supporting evidence</h2><p>Explore the details that belong to this topic.</p>
                <ul className="related-list">{evidence.map(node => <li key={node.id}><button type="button" onClick={() => openNode(node, findChapter(chapters, node.id, chapterId ?? ''))}>{node.title} →</button></li>)}</ul>
              </section>
            )}
            {nextSteps.length > 0 && (
              <section><h2>Next steps</h2><p>Follow a related topic or implementation area from here.</p>
                <ul className="related-list">{nextSteps.map(node => <li key={node.id}><button type="button" onClick={() => openNode(node, findChapter(chapters, node.id, chapterId ?? ''))}>{node.title} →</button></li>)}</ul>
              </section>
            )}
          </article>
        )}
      </main>
    </div>
  );
}
