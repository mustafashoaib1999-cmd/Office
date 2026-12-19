import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './app/App';
import { bootstrap } from './bootstrap';
import './styles/tokens.css';
import './styles/app.css';
import './styles/docs.css';
import './styles/office.css';
import './styles/grid.css';
import './styles/reader.css';
import './styles/slides.css';

void bootstrap();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
