import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { FieldGuide } from './FieldGuide';
import './style.css';

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error('Template root element not found');
}

createRoot(rootElement).render(
  <StrictMode>
    <FieldGuide />
  </StrictMode>,
);
