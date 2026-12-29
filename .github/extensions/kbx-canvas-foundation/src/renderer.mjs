import { escapeHtml, normalizeTheme } from './contracts.mjs';

function isSafeHref(value) {
  if (typeof value !== 'string' || value.trim().length === 0) {
    return false;
  }

  const trimmed = value.trim();
  if (trimmed.startsWith('#') || trimmed.startsWith('/') || trimmed.startsWith('./') || trimmed.startsWith('../')) {
    return true;
  }

  try {
    const parsed = new URL(trimmed, 'http://127.0.0.1');
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' || parsed.protocol === 'mailto:';
  } catch {
    return false;
  }
}

export function renderCanvasDocument(state, { variant = false } = {}) {
  const normalizedTheme = normalizeTheme(state && state.theme ? state.theme : 'dark');
  const items = Array.isArray(state && state.items) ? state.items : [];
  const links = Array.isArray(state && state.links) ? state.links : [];
  const status = state && state.status ? state.status : 'ready';

  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${escapeHtml(state && state.title ? state.title : 'KBX canvas')}</title>
    <style>
      :where(:root) {
        color-scheme: light dark;
        --bg: #0b0d12;
        --panel: #171b22;
        --panel-alt: #1f2430;
        --text: #f3f6fb;
        --muted: #b5bfce;
        --accent: #7ea9ff;
        --accent-strong: #5c8cff;
        --border: rgba(255,255,255,0.12);
        --success: #70d6a3;
        --error: #ff8e8e;
        --shadow: rgba(10, 12, 18, 0.26);
      }

      body[data-theme='light'] {
        --bg: #f3f6fb;
        --panel: #ffffff;
        --panel-alt: #edf3fb;
        --text: #1d2430;
        --muted: #5c6676;
        --accent: #3f79ff;
        --accent-strong: #204fd1;
        --border: rgba(0,0,0,0.08);
        --success: #12683e;
        --error: #b42318;
        --shadow: rgba(23, 31, 41, 0.08);
      }

      body[data-theme='sepia'] {
        --bg: #f4eddc;
        --panel: #fffaf0;
        --panel-alt: #f1e5c5;
        --text: #2b2013;
        --muted: #6a5846;
        --accent: #a7671a;
        --accent-strong: #7c4a15;
        --border: rgba(88,63,33,0.14);
        --success: #12683e;
        --error: #a32018;
        --shadow: rgba(72, 52, 31, 0.1);
      }

      body[data-theme='ocean'] {
        --bg: #071b2d;
        --panel: #0b2743;
        --panel-alt: #113454;
        --text: #e7f3ff;
        --muted: #a8c7ea;
        --accent: #7fdaf7;
        --accent-strong: #39a9dd;
        --border: rgba(160, 225, 255, 0.2);
        --shadow: rgba(11, 39, 67, 0.22);
      }

      * { box-sizing: border-box; }

      html, body {
        margin: 0;
        min-height: 100%;
        min-width: 100%;
      }

      body {
        --canvas-bg: var(--bg);
        --canvas-panel: var(--panel);
        --canvas-panel-alt: var(--panel-alt);
        --canvas-text: var(--text);
        --canvas-muted: var(--muted);
        --canvas-border: var(--border);
        --canvas-focus: var(--accent);
        --canvas-link: var(--accent);
        --canvas-error: var(--error);
        --canvas-success: var(--success);
        min-height: 100vh;
        padding: 1rem;
        background: var(--canvas-bg);
        color: var(--canvas-text);
        font-family: var(--font-sans, "Segoe UI", sans-serif);
      }

      body[data-host-theme] {
        --canvas-bg: var(--background-color-default);
        --canvas-panel: var(--background-color-default);
        --canvas-panel-alt: var(--background-color-default);
        --canvas-text: var(--text-color-default);
        --canvas-muted: var(--text-color-muted, var(--text-color-default));
        --canvas-border: var(--border-color-default, var(--text-color-default));
        --canvas-focus: var(--color-focus-outline, var(--text-color-default));
        --canvas-link: var(--text-color-default);
        --canvas-error: var(--text-color-default);
        --canvas-success: var(--text-color-default);
      }

      .shell {
        width: min(100%, 72rem);
        margin: 0 auto;
        display: grid;
        gap: 1rem;
      }

      .card {
        background: var(--canvas-panel);
        border: 1px solid var(--canvas-border);
        border-radius: 0.75rem;
        box-shadow: 0 0.5rem 1rem var(--shadow);
      }

      .toolbar {
        display: flex;
        justify-content: space-between;
        align-items: center;
        gap: 0.75rem;
        padding: 1rem 1.25rem;
      }

      .title {
        margin: 0;
        font-size: clamp(1.2rem, 2vw, 1.8rem);
      }

      .actions {
        display: flex;
        flex-wrap: wrap;
        gap: 0.5rem;
      }

      button {
        appearance: none;
        border: 1px solid var(--canvas-border);
        background: var(--canvas-panel-alt);
        color: var(--canvas-text);
        border-radius: 0.5rem;
        padding: 0.65rem 0.9rem;
        font: inherit;
        cursor: pointer;
      }

      button:focus-visible,
      a:focus-visible {
        outline: 0.125rem solid var(--canvas-focus);
        outline-offset: 0.125rem;
      }

      button:disabled { cursor: not-allowed; }

      .theme-notice { color: var(--canvas-muted); }

      .content {
        display: grid;
        gap: 1rem;
        padding: 0 1.25rem 1.25rem;
      }

      .status {
        display: inline-flex;
        align-items: center;
        gap: 0.5rem;
        border-radius: 100vmax;
        padding: 0.35rem 0.7rem;
        border: 1px solid var(--canvas-border);
        background: var(--canvas-panel-alt);
        color: var(--canvas-muted);
        font-size: 0.9rem;
      }

      .status[data-severity='error'] { color: var(--canvas-error); }
      .status[data-severity='success'] { color: var(--canvas-success); }

      .section {
        display: grid;
        gap: 0.75rem;
      }

      .section h2 {
        margin: 0;
        font-size: 1rem;
      }

      ul {
        margin: 0;
        padding: 0;
        list-style: none;
        display: grid;
        gap: 0.65rem;
      }

      .item,
      .link {
        background: var(--canvas-panel-alt);
        border: 1px solid var(--canvas-border);
        border-radius: 0.65rem;
        padding: 0.8rem 0.9rem;
      }

      .item-header {
        display: flex;
        justify-content: space-between;
        gap: 0.5rem;
        align-items: center;
      }

      .tag {
        display: inline-flex;
        padding: 0.2rem 0.5rem;
        border-radius: 100vmax;
        font-size: 0.74rem;
        border: 1px solid var(--canvas-border);
        background: rgba(255,255,255,0.04);
      }

      .muted {
        color: var(--canvas-muted);
      }

      a {
        color: var(--canvas-link);
        text-decoration: underline;
      }

      .placeholder {
        background: var(--canvas-panel-alt);
        border: 1px dashed var(--canvas-border);
        border-radius: 0.75rem;
        padding: 1rem;
        color: var(--canvas-muted);
      }

      [hidden] { display: none !important; }

      @media (max-width: 36rem) {
        .toolbar {
          align-items: flex-start;
          flex-direction: column;
        }

        .actions {
          width: 100%;
        }

        .actions button {
          flex: 1 1 8rem;
        }
      }
    </style>
  </head>
  <body data-theme="${escapeHtml(normalizedTheme)}" data-artifact-id="${escapeHtml(state && state.artifactId ? state.artifactId : '')}">
    <main class="shell">
      <header class="card toolbar">
        <div>
          <h1 class="title">${escapeHtml(state && state.title ? state.title : 'KBX Canvas')}</h1>
        </div>
        <div class="actions">
          <button id="themeToggle" type="button" aria-label="Toggle theme">Toggle theme</button>
          <span id="themeNotice" class="theme-notice" hidden>Theme follows the host.</span>
          <button id="addItem" type="button" aria-label="Add sample item"${variant ? ' hidden' : ''}>Add sample item</button>
        </div>
      </header>

      <div id="content" class="card content">
        <div id="loading" class="status" role="status" aria-live="polite">Loading canvas…</div>
        <div id="error" class="status" data-severity="error" role="alert" aria-live="assertive" hidden>Unable to load this canvas.</div>
        <div id="empty" class="placeholder" role="status" aria-live="polite" hidden>No items are currently available for this KBX canvas.</div>

        <div id="shell" class="section" aria-busy="true" hidden>
          <div id="stateBadge" class="status" data-severity="${status === 'error' ? 'error' : 'success'}" role="status" aria-live="polite">${escapeHtml(status)}</div>
          <div id="variantContent"${variant ? '' : ' hidden'}></div>
          <div id="genericContent" class="section"${variant ? ' hidden' : ''}>
          <div class="section">
            <h2>Items</h2>
            <ul id="items" aria-label="Canvas items"></ul>
          </div>
          <div class="section">
            <h2>Links</h2>
            <ul id="links" aria-label="Canvas links"></ul>
          </div>
          </div>
        </div>
      </div>
    </main>

    <script type="module">
      const root = document.body;
      const loadingEl = document.getElementById('loading');
      const errorEl = document.getElementById('error');
      const emptyEl = document.getElementById('empty');
      const shellEl = document.getElementById('shell');
      const stateBadge = document.getElementById('stateBadge');
      const itemListEl = document.getElementById('items');
      const linkListEl = document.getElementById('links');
      const themeToggle = document.getElementById('themeToggle');
      const themeNotice = document.getElementById('themeNotice');
      const addItemButton = document.getElementById('addItem');
      const titleEl = document.querySelector('.title');
      const variantContent = document.getElementById('variantContent');
      const hasVariant = ${variant};
      let variantRenderer;
      const params = new URLSearchParams(window.location.search);
      const artifactId = params.get('artifactId') || root.dataset.artifactId;
      const capability = params.get('capability');
      const themeCycle = ['dark', 'light', 'sepia', 'ocean'];
      const renderStatuses = ['loading', 'ready', 'empty', 'error'];
      let renderedRevision = -1;
      let renderCount = 0;
      let themeSaving = false;

      function updateThemeControl() {
        const hostStyle = getComputedStyle(root);
        const hasHostTheme = Boolean(
          hostStyle.getPropertyValue('--background-color-default').trim() &&
          hostStyle.getPropertyValue('--text-color-default').trim()
        );
        if (root.hasAttribute('data-host-theme') !== hasHostTheme) {
          root.toggleAttribute('data-host-theme', hasHostTheme);
        }
        themeToggle.disabled = themeSaving || hasHostTheme;
        themeNotice.hidden = !hasHostTheme;
      }

      const themeObserver = new MutationObserver(updateThemeControl);
      themeObserver.observe(document.documentElement, { attributes: true });
      themeObserver.observe(root, { attributes: true });
      themeObserver.observe(document.head, { attributes: true, childList: true, characterData: true, subtree: true });
      document.head.addEventListener('load', updateThemeControl, true);
      window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', updateThemeControl);
      document.addEventListener('visibilitychange', () => {
        if (!document.hidden) updateThemeControl();
      });
      // CSSOM changes do not emit mutation events.
      window.setInterval(() => {
        if (!document.hidden) updateThemeControl();
      }, 1000);
      updateThemeControl();

      function isSafeHref(value) {
        if (typeof value !== 'string' || value.trim().length === 0) {
          return false;
        }

        const trimmed = value.trim();
        if (trimmed.startsWith('#') || trimmed.startsWith('/') || trimmed.startsWith('./') || trimmed.startsWith('../')) {
          return true;
        }

        try {
          const parsed = new URL(trimmed, 'http://127.0.0.1');
          return parsed.protocol === 'http:' || parsed.protocol === 'https:' || parsed.protocol === 'mailto:';
        } catch {
          return false;
        }
      }

      function createSafeLink(href, label) {
        const anchor = document.createElement('a');
        if (isSafeHref(href)) {
          anchor.href = href;
          anchor.rel = 'noreferrer noopener';
        } else {
          anchor.href = '#';
          anchor.setAttribute('aria-disabled', 'true');
          anchor.setAttribute('data-invalid', 'true');
        }
        anchor.textContent = label;
        return anchor;
      }

      function renderState(state) {
        if (!state || !state.artifactId) {
          showError('Canvas state is missing its artifact identity.');
          return;
        }
        const revision = state.revision ?? 0;
        if (!Number.isSafeInteger(revision) || revision < 0) {
          showError('Canvas state has an invalid revision.');
          return;
        }
        if (revision < renderedRevision) return;
        renderedRevision = revision;
        renderCount += 1;

        itemListEl.replaceChildren();
        linkListEl.replaceChildren();

        const items = Array.isArray(state.items) ? state.items.filter((item) => item && typeof item === 'object') : [];
        const links = Array.isArray(state.links) ? state.links.filter((link) => link && typeof link === 'object') : [];
        const theme = themeCycle.includes(state.theme) ? state.theme : 'dark';
        const status = renderStatuses.includes(state.status) ? state.status : 'ready';
        const message = typeof state.message === 'string' ? state.message : '';
        root.dataset.theme = theme;
        document.title = state.title || 'KBX canvas';
        titleEl.textContent = state.title || 'KBX Canvas';
        shellEl.setAttribute('aria-busy', status === 'loading' ? 'true' : 'false');
        loadingEl.textContent = message || 'Loading canvas…';
        errorEl.textContent = message || 'Unable to load this canvas.';
        emptyEl.textContent = message || 'No items are currently available for this KBX canvas.';
        loadingEl.hidden = status !== 'loading';
        errorEl.hidden = status !== 'error';
        emptyEl.hidden = status !== 'empty' && !(status === 'ready' && items.length === 0 && !hasVariant);
        shellEl.hidden = status !== 'ready' && status !== 'empty';
        stateBadge.textContent = status === 'ready' && message ? message : status;
        stateBadge.dataset.severity = status === 'error' ? 'error' : status === 'ready' ? 'success' : '';

        if (status === 'loading' || status === 'error') {
          return;
        }

        if (hasVariant) {
          variantContent.replaceChildren();
          try {
            variantRenderer.render(state, variantContent, { createSafeLink, sendAction });
          } catch {
            showError('Unable to render this canvas variant.');
          }
          return;
        }

        for (const item of items) {
          const li = document.createElement('li');
          li.className = 'item';

          const header = document.createElement('div');
          header.className = 'item-header';

          const title = document.createElement('strong');
          title.textContent = item.title || 'Untitled item';

          const tag = document.createElement('span');
          tag.className = 'tag';
          tag.textContent = item.status || 'active';

          header.append(title, tag);

          const description = document.createElement('div');
          description.className = 'muted';
          description.textContent = item.description || '';

          li.append(header, description);

          if (item.url) {
            const anchor = document.createElement('a');
            if (isSafeHref(item.url)) {
              anchor.href = item.url;
              anchor.rel = 'noreferrer noopener';
            } else {
              anchor.href = '#';
              anchor.setAttribute('aria-disabled', 'true');
              anchor.setAttribute('data-invalid', 'true');
            }
            anchor.textContent = 'Open';
            li.appendChild(anchor);
          }

          itemListEl.appendChild(li);
        }

        if (links.length === 0) {
          const placeholder = document.createElement('li');
          placeholder.className = 'placeholder';
          placeholder.textContent = 'No links available.';
          linkListEl.appendChild(placeholder);
        } else {
          for (const link of links) {
            const li = document.createElement('li');
            li.className = 'link';
            const anchor = document.createElement('a');
            if (isSafeHref(link.href)) {
              anchor.href = link.href;
              anchor.rel = 'noreferrer noopener';
            } else {
              anchor.href = '#';
              anchor.setAttribute('aria-disabled', 'true');
              anchor.setAttribute('data-invalid', 'true');
            }
            anchor.textContent = link.label || 'Link';
            li.appendChild(anchor);
            linkListEl.appendChild(li);
          }
        }
      }

      function showError(message, keepContent = false) {
        errorEl.textContent = message;
        errorEl.hidden = false;
        loadingEl.hidden = true;
        if (!keepContent) {
          shellEl.hidden = true;
          emptyEl.hidden = true;
        }
        shellEl.setAttribute('aria-busy', 'false');
      }

      function handleError() {
        showError('Unable to load this canvas. Please try again.');
      }

      async function loadState() {
        if (!artifactId) {
          handleError();
          return;
        }

        loadingEl.hidden = false;
        errorEl.hidden = true;
        shellEl.setAttribute('aria-busy', 'true');
        const startingRenderCount = renderCount;
        try {
          const response = await fetch(\`/api/canvas/\${encodeURIComponent(artifactId)}\`, {
            headers: { 'x-kbx-canvas-token': capability },
          });
          if (!response.ok) {
            throw new Error('Request failed');
          }
          const state = await response.json();
          renderState(state);
        } catch {
          if (startingRenderCount === renderCount) {
            handleError();
          }
        }
      }

      async function sendAction(action, payload) {
        if (!artifactId) {
          showError('This canvas cannot be updated because it has no artifact identity.', true);
          return;
        }

        try {
          const response = await fetch(\`/api/canvas/\${encodeURIComponent(artifactId)}\`, {
            method: 'POST',
            headers: { 'content-type': 'application/json', 'x-kbx-canvas-token': capability },
            body: JSON.stringify({ action, payload }),
          });
          if (!response.ok) {
            throw new Error('Canvas update failed.');
          }
          const state = await response.json();
          renderState(state);
        } catch {
          showError('Unable to update this canvas. Please try again.', true);
        }
      }

      themeToggle.addEventListener('click', async () => {
        if (themeToggle.disabled) return;
        themeSaving = true;
        updateThemeControl();
        const current = root.dataset.theme || 'dark';
        const index = themeCycle.indexOf(current);
        const next = themeCycle[(index + 1) % themeCycle.length];
        try {
          await sendAction('set_theme', { theme: next });
        } finally {
          themeSaving = false;
          updateThemeControl();
        }
      });

      addItemButton.addEventListener('click', async () => {
        const next = {
          title: 'Follow-up action',
          description: 'Auto-created from the generic canvas shell.',
          status: 'active',
          url: 'https://example.com/next-step',
        };

        await sendAction('append_item', next);
      });

      document.addEventListener('click', (event) => {
        if (!(event.target instanceof Element)) {
          return;
        }
        const anchor = event.target.closest('a[href]');
        if (!anchor) {
          return;
        }

        const href = anchor.getAttribute('href');
        if (!href || !isSafeHref(href)) {
          event.preventDefault();
          return;
        }
      });

      function connectEventStream() {
        if (!artifactId) {
          return;
        }

        if (window.__kbxCanvasEventSource && window.__kbxCanvasEventSource.readyState !== EventSource.CLOSED) {
          return;
        }

        const source = new EventSource(\`/api/canvas/\${encodeURIComponent(artifactId)}/events?capability=\${encodeURIComponent(capability)}\`);
        window.__kbxCanvasEventSource = source;

        source.addEventListener('state', (event) => {
          try {
            const message = JSON.parse(event.data);
            renderState(message);
          } catch {
            showError('Received an invalid live canvas update.');
          }
        });

        source.addEventListener('error', () => {
          if (source.readyState === EventSource.CLOSED) {
            window.setTimeout(() => {
              if (window.__kbxCanvasEventSource === source) {
                window.__kbxCanvasEventSource = null;
              }
              connectEventStream();
            }, 1000);
          }
        });
      }

      if (hasVariant) {
        try {
          variantRenderer = await import('/variant-renderer.mjs?capability=' + encodeURIComponent(capability));
          if (typeof variantRenderer.render !== 'function') throw new Error('Missing render function');
        } catch {
          variantRenderer = null;
          showError('Unable to load the canvas variant renderer.');
        }
      }
      if (!hasVariant || variantRenderer) {
        connectEventStream();
        loadState();
      }
    </script>
  </body>
</html>`;
}
