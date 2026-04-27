/**
 * CodeBuddy CLI Connection Integration Tests
 *
 * These tests verify actual connectivity to the CodeBuddy CLI.
 * They are skipped under Jest because the SDK is mocked.
 * Use `node scripts/test-codebuddy-cli.mjs` for real CLI testing.
 */

import { existsSync } from 'fs';

import { resolveCodebuddyCliPath } from '@/providers/codebuddy/runtime/CodebuddyBinaryLocator';

const CLI_PATH = resolveCodebuddyCliPath(undefined, undefined, '');

// These tests require the real SDK which is mocked under Jest.
// Always skip under Jest; use scripts/test-codebuddy-cli.mjs for real CLI tests.
const describeIfCli = describe.skip;

describeIfCli('CodeBuddy CLI Connection', () => {
  it('should locate CodeBuddy CLI', () => {
    expect(CLI_PATH).toBeTruthy();
    expect(existsSync(CLI_PATH!)).toBe(true);
  });

  // Remaining CLI tests are in scripts/test-codebuddy-cli.mjs
  // which uses the real SDK without Jest mocking.
});

describe('CodeBuddy CLI Binary Locator', () => {
  it('should find CLI in PATH', () => {
    const path = resolveCodebuddyCliPath(undefined, undefined, '');
    expect(path === null || (path != null && existsSync(path))).toBe(true);
  });

  it('should use explicit path when provided', () => {
    const explicitPath = '/opt/homebrew/bin/codebuddy';
    const path = resolveCodebuddyCliPath(undefined, explicitPath, '');
    expect(path).toBe(explicitPath);
  });

  it('should use hostname-scoped path', () => {
    const hostnamePath = '/opt/homebrew/bin/codebuddy';
    const path = resolveCodebuddyCliPath(hostnamePath, undefined, '');
    expect(path).toBe(hostnamePath);
  });
});
