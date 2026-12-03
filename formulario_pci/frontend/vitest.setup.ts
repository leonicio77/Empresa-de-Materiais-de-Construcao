import '@testing-library/jest-dom/vitest';
import { afterEach } from 'vitest';
import { cleanup } from '@testing-library/react';

// vitest.config.ts sets `globals: false`, so @testing-library/react's own
// automatic `afterEach(cleanup)` never registers (it detects a global test
// runner via `typeof afterEach === 'function'`, which is false here). Without
// this, DOM from one test leaks into the next, and queries like
// getByLabelText can silently match a stale element from a previous test.
afterEach(() => {
  cleanup();
});
