import { expect, test } from '@playwright/test';

/**
 * Confirmed defects of the target version (docs/BUG-REPORTS.md). Their tests keep the normal
 * assertions and FAIL while the defect exists.
 */
export const bugs = {
  'BUG-001': 'SSH access to a wiki opens the code repository instead',
  'BUG-002': 'Repeated workflow runs hang forever and cannot be cancelled',
  'BUG-003': 'Mail is sent with an invalid sender address',
} as const;

export const DEFECT = 'issue';
export const REGISTERED = 'registered-behaviour';
export const OBSERVED = 'observed-behaviour';

/** `behaviour` is what the defect does today. Another wrong behaviour is reported as a new failure. */
export function knownDefect(bug: keyof typeof bugs, behaviour: string) {
  return {
    annotation: [
      { type: DEFECT, description: `${bug}: ${bugs[bug]}` },
      { type: REGISTERED, description: behaviour },
    ],
  };
}

/** Compares the behaviour and records it for the summary. The last step of a known-defect test. */
export function expectBehaviour(observed: string, expected: string): void {
  test.info().annotations.push({ type: OBSERVED, description: observed });
  expect(observed).toBe(expected);
}
