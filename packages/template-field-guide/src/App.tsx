import { useEffect, useRef, useState, type MouseEvent } from 'react';
import type { KBNode } from '@anokye-labs/kbexplorer-core';
import { buildGuideChapters, filterChapters, findChapter, type GuideState } from './guide';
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
  const filteredChapters = filterChapters(chapters, query);
  const matchingTopicCount = filteredChapters.reduce((count, item) => count + item.nodes.length, 0);
  const chapter = chapters.find(item => item.id === chapterId);
  const selectedNode = state.status === 'ready' ? state.graph.nodes.find(node => node.id === nodeId) : undefined;
  const related = state.status === 'ready' && selectedNode
    ? (state.graph.related[selectedNode.id] ?? [])
      .map(id => state.graph.nodes.find(node => node.id === id))
      .filter((node): node is KBNode => Boolean(node))
    : [];
  const position = chapter && selectedNode ? chapter.nodes.findIndex(node => node.id === selectedNode.id) : -1;
  const next = chapter && position >= 0 ? chapter.nodes[position + 1] : undefined;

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
              <div className="notice"><strong>No chapters yet.</strong> {onRetry ? <button type="button" onClick={retry}>Try loading again</button> : 'Return when a guide is available.'}</div>
            ) : (
              <>
                <label htmlFor="topic-search">Find a topic</label>
                <input id="topic-search" type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder="Search topic titles" />
                {query.trim() && <p className="search-status" role="status" aria-live="polite">
                  {matchingTopicCount === 0
                    ? 'No topics match. Try another title.'
                    : `${matchingTopicCount} ${matchingTopicCount === 1 ? 'topic' : 'topics'} found.`}
                </p>}
                <div className="chapter-list">
                  {filteredChapters.map(item => (
                    <section className="chapter-card" key={item.id}>
                      <p className="eyebrow">Chapter {chapters.findIndex(chapter => chapter.id === item.id) + 1}</p>
                      <h2>{item.title}</h2><p>{item.description}</p>
                      {!query.trim() && item.nodes[0] && <p>Begin with: {item.nodes[0].title}</p>}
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
            <p className="eyebrow">Chapter {chapters.indexOf(chapter) + 1} of {chapters.length}</p>
            <h1 ref={headingRef} tabIndex={-1}>{chapter.title}</h1><p>{chapter.description}</p>
            <h2>Your path</h2>
            {chapter.nodes.length === 0 ? <p>There are no topics in this chapter yet.</p> : (
              <ol className="path-list">{chapter.nodes.map(node => <li key={node.id}><button type="button" onClick={() => openNode(node, chapter.id)}>{node.title} <span aria-hidden="true">→</span></button></li>)}</ol>
            )}
          </section>
        )}
        {state.status === 'ready' && selectedNode && (
          <article>
            <p className="eyebrow">{chapter?.title ?? 'Explore'}</p>
            <h1 ref={headingRef} tabIndex={-1}>{selectedNode.title}</h1>
            <div className="reading">{selectedNode.rawContent || 'No text is available for this topic.'}</div>
            {next && <section className="next-card"><h2>Next on your path</h2><button type="button" className="primary" onClick={() => openNode(next, chapter!.id)}>{next.title} →</button></section>}
            {related.length > 0 && (
              <section><h2>Explore related topics</h2><p>Branch out, then return to your chapter when you are ready.</p>
                <ul className="related-list">{related.map(node => <li key={node.id}><button type="button" onClick={() => openNode(node, findChapter(chapters, node.id, chapterId ?? ''))}>{node.title} →</button></li>)}</ul>
              </section>
            )}
          </article>
        )}
      </main>
    </div>
  );
}
