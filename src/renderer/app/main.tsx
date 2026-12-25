import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '../shared/base.css';
import { App } from './App';
import { Rescue } from './Rescue';
import './app.css';

if (/Mac/.test(navigator.userAgent)) document.documentElement.dataset.platform = 'mac';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Rescue>
      <App />
    </Rescue>
  </StrictMode>,
);
