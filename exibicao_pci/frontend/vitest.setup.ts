import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach } from 'vitest';

// `globals: false`: o cleanup automático do Testing Library não se registra
// sozinho (ver formulario_pci/frontend/vitest.setup.ts).
afterEach(() => {
  cleanup();
  localStorage.clear();
});
