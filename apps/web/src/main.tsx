import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import { installMongolianZodErrors } from '@/lib/zod-mn';
import App from './App.tsx';

installMongolianZodErrors();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
