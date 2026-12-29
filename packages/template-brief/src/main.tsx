import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BriefRuntime } from './BriefRuntime';

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error('Missing root element');
}

createRoot(rootElement).render(
  <StrictMode>
    <BriefRuntime />
  </StrictMode>,
);
