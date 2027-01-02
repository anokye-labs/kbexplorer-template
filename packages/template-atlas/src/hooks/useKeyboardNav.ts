import { useEffect } from 'react';
import type { KBGraph } from '../types';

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

      // Leave modified keys to the browser and let the focused control handle its own keys.
      if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;

      const target = e.target;
      if (target instanceof HTMLElement && target.isContentEditable) return;
      if (
        target instanceof Element &&
        target.closest('input, textarea, select, dialog, [role="dialog"], [role="menu"], [role="listbox"]')
      ) {
        return;
      }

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
          const hash = window.location.hash;
          const match = hash.match(/#\/node\/(.+)/);
          if (!match) break;
          const currentId = decodeURIComponent(match[1]);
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
