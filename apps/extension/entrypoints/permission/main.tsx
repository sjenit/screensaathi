import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@/assets/theme.css';
import './permission.css';
import { PermissionApp } from './PermissionApp';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <PermissionApp />
  </StrictMode>,
);
