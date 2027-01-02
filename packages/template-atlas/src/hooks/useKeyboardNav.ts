import { useEffect } from 'react';
import { parsePath } from 'react-router-dom';
import type { KBGraph } from '../types';

function decodeSegment(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

// Router params conflate a slash with a literal "%2F" in a file name.
// Read the original path segments so each is decoded exactly once.
export function nodeIdFromPath(path: string): string | null {
  const match = parsePath(path).pathname?.match(/^\/?([^/]+)\/([^/]+)\/*$/);
  if (!match || decodeSegment(match[1]).toLowerCase() !== 'node') return null;
  return decodeSegment(match[2]);
}

/**
 * Global keyboard shortcuts.
 *
 * t          → cycle theme (built-ins + config themes, via the live theme map)
 * ←/→        → prev/next node (reading view)
 * Ctrl-K / / → open search palette (delegated to onOpenSearch)
 */
export function useKeyboardNav(
  graph: KBGraph | null,
  cycleTheme: () => void,
  onOpenSearch?: () => void,
): void {
  useEffect(() => {
    function handler(e: KeyboardEvent) {
      // Ctrl-K: open search palette (fires even inside inputs — mirrors VS Code
      // behaviour). When search is disabled (no onOpenSearch), let the browser
      // keep its default Ctrl-K behaviour instead of swallowing the key.
      if (onOpenSearch && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        onOpenSearch();
        return;
      }

      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if ((e.target as HTMLElement)?.isContentEditable) return;

      switch (e.key) {
        case '/': {
          if (!onOpenSearch) break;
          e.preventDefault();
          onOpenSearch();
          break;
        }
        case 't': {
          cycleTheme();
          break;
        }
        case 'ArrowLeft':
        case 'ArrowRight': {
          if (!graph) break;
          // Rapid key presses can update the hash before React renders the next node.
          const currentId = nodeIdFromPath(window.location.hash.slice(1));
          if (!currentId) break;
          const idx = graph.nodes.findIndex(n => n.id === currentId);
          if (idx < 0) break;
          const next = e.key === 'ArrowRight'
            ? (idx + 1) % graph.nodes.length
            : (idx - 1 + graph.nodes.length) % graph.nodes.length;
          window.location.hash = `#/node/${encodeURIComponent(graph.nodes[next].id)}`;
          break;
        }
      }
    }

    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [graph, cycleTheme, onOpenSearch]);
}
