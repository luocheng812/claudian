#!/usr/bin/env node
/**
 * CodeBuddy CLI Connection Test Script
 *
 * This script tests actual connectivity to the CodeBuddy CLI using the real SDK.
 * Run with: node scripts/test-codebuddy-cli.mjs
 */

import { existsSync } from 'fs';
import { query } from '@tencent-ai/agent-sdk';

const CLI_PATH = process.env.CODEBUDDY_CODE_PATH || '/opt/homebrew/bin/codebuddy';
const TEST_TIMEOUT = 60000;

if (!existsSync(CLI_PATH)) {
  console.error(`❌ CodeBuddy CLI not found at: ${CLI_PATH}`);
  console.error('Set CODEBUDDY_CODE_PATH environment variable to specify the path.');
  process.exit(1);
}

console.log(`🔍 CodeBuddy CLI found at: ${CLI_PATH}`);
console.log('');

const tests = [];
let passed = 0;
let failed = 0;

function test(name, fn) {
  tests.push({ name, fn });
}

async function runTests() {
  for (const { name, fn } of tests) {
    process.stdout.write(`  ${name} ... `);
    try {
      await Promise.race([
        fn(),
        new Promise((_, reject) =>
          setTimeout(() => reject(new Error('Timeout')), TEST_TIMEOUT)
        ),
      ]);
      console.log('✅');
      passed++;
    } catch (error) {
      console.log(`❌ ${error.message}`);
      failed++;
    }
  }
}

// Test 1: Simple query
test('should execute a simple query', async () => {
  const q = query({
    prompt: 'Say "pong" and nothing else.',
    options: {
      pathToCodebuddyCode: CLI_PATH,
      permissionMode: 'bypassPermissions',
      model: 'kimi-k2.6-ioa',
      maxTurns: 1,
    },
  });

  const messages = [];
  for await (const message of q) {
    messages.push(message);
    if (message.type === 'result') break;
  }

  if (messages.length === 0) {
    throw new Error('No messages received');
  }

  const resultMessage = messages.find(m => m.type === 'result');
  if (resultMessage && resultMessage.subtype !== 'success') {
    throw new Error(`Result error: ${resultMessage.subtype}`);
  }
});

// Test 2: Session init
test('should receive session_init', async () => {
  const q = query({
    prompt: 'Say "hello"',
    options: {
      pathToCodebuddyCode: CLI_PATH,
      permissionMode: 'bypassPermissions',
      model: 'kimi-k2.6-ioa',
      maxTurns: 1,
    },
  });

  let sessionInitReceived = false;
  let sessionId = null;

  for await (const message of q) {
    if (message.type === 'system' && message.subtype === 'init') {
      sessionInitReceived = true;
      sessionId = message.session_id;
    }
    if (message.type === 'result') break;
  }

  if (!sessionInitReceived) {
    throw new Error('No session_init received');
  }
  if (!sessionId) {
    throw new Error('No session ID in init');
  }
});

// Test 3: Supported commands
test('should list supported commands', async () => {
  const q = query({
    prompt: 'Say "test"',
    options: {
      pathToCodebuddyCode: CLI_PATH,
      permissionMode: 'bypassPermissions',
      model: 'kimi-k2.6-ioa',
      maxTurns: 1,
    },
  });

  const commands = await q.supportedCommands();

  if (!Array.isArray(commands)) {
    throw new Error('commands is not an array');
  }
});

// Test 4: Supported models
test('should list supported models', async () => {
  const q = query({
    prompt: 'Say "test"',
    options: {
      pathToCodebuddyCode: CLI_PATH,
      permissionMode: 'bypassPermissions',
      model: 'kimi-k2.6-ioa',
      maxTurns: 1,
    },
  });

  const models = await q.supportedModels();

  if (!Array.isArray(models)) {
    throw new Error('models is not an array');
  }
  if (models.length === 0) {
    throw new Error('models array is empty');
  }

  const modelIds = models.map(m => m.id || m.value);
  if (!modelIds.includes('kimi-k2.6-ioa')) {
    throw new Error(`Expected model kimi-k2.6-ioa not found in: ${modelIds.join(', ')}`);
  }
});

// Test 5: Account info
test('should get account info', async () => {
  const q = query({
    prompt: 'Say "test"',
    options: {
      pathToCodebuddyCode: CLI_PATH,
      permissionMode: 'bypassPermissions',
      model: 'kimi-k2.6-ioa',
      maxTurns: 1,
    },
  });

  const accountInfo = await q.accountInfo();

  if (!accountInfo || typeof accountInfo !== 'object') {
    throw new Error('Invalid account info');
  }
});

// Test 5b: Dynamic methods (setModel, setPermissionMode)
test('should support dynamic setModel and setPermissionMode', async () => {
  const q = query({
    prompt: 'Say "test"',
    options: {
      pathToCodebuddyCode: CLI_PATH,
      permissionMode: 'bypassPermissions',
      model: 'kimi-k2.6-ioa',
      maxTurns: 2,
    },
  });

  let sessionEstablished = false;

  for await (const message of q) {
    if (message.type === 'system' && message.subtype === 'init') {
      sessionEstablished = true;

      // Test setModel
      await q.setModel('glm-5.1-ioa');

      // Test setPermissionMode
      await q.setPermissionMode('plan');

      await q.interrupt();
      break;
    }
  }

  if (!sessionEstablished) {
    throw new Error('Session not established');
  }
});

// Test 6: Session resumption
test('should support session resumption', async () => {
  // First query
  const q1 = query({
    prompt: 'Say "ok"',
    options: {
      pathToCodebuddyCode: CLI_PATH,
      permissionMode: 'bypassPermissions',
      model: 'kimi-k2.6-ioa',
      maxTurns: 2,
    },
  });

  let sessionId = null;
  for await (const message of q1) {
    if (message.type === 'system' && message.subtype === 'init') {
      sessionId = message.session_id;
    }
    if (message.type === 'result') break;
  }

  if (!sessionId) {
    throw new Error('No session ID from first query');
  }

  // Resume
  const q2 = query({
    prompt: 'Say "resumed"',
    options: {
      pathToCodebuddyCode: CLI_PATH,
      permissionMode: 'bypassPermissions',
      model: 'kimi-k2.6-ioa',
      maxTurns: 2,
      resume: sessionId,
    },
  });

  let resumedSessionId = null;
  for await (const message of q2) {
    if (message.type === 'system' && message.subtype === 'init') {
      resumedSessionId = message.session_id;
    }
    if (message.type === 'result') break;
  }

  if (resumedSessionId !== sessionId) {
    throw new Error(`Session mismatch: ${resumedSessionId} !== ${sessionId}`);
  }
});

// Test 7: Interruption
test('should handle interruption', async () => {
  const q = query({
    prompt: 'Count from 1 to 100 slowly.',
    options: {
      pathToCodebuddyCode: CLI_PATH,
      permissionMode: 'bypassPermissions',
      model: 'kimi-k2.6-ioa',
      maxTurns: 1,
    },
  });

  let messageCount = 0;

  // Set a timeout to interrupt
  const interruptTimeout = setTimeout(async () => {
    await q.interrupt();
  }, 3000);

  for await (const message of q) {
    messageCount++;
    if (messageCount >= 2) {
      clearTimeout(interruptTimeout);
      await q.interrupt();
      break;
    }
  }

  clearTimeout(interruptTimeout);

  if (messageCount === 0) {
    throw new Error('No messages before interruption');
  }
});

// Test 8: Tool use
test('should handle tool_use in response', async () => {
  const q = query({
    prompt: 'What files are in the current directory? List them.',
    options: {
      pathToCodebuddyCode: CLI_PATH,
      permissionMode: 'bypassPermissions',
      model: 'kimi-k2.6-ioa',
      maxTurns: 2,
    },
  });

  let completed = false;

  for await (const message of q) {
    if (message.type === 'result') {
      completed = true;
      break;
    }
  }

  if (!completed) {
    throw new Error('Query did not complete');
  }
});

// Run all tests
console.log('Running CodeBuddy CLI connection tests...\n');

runTests().then(() => {
  console.log('');
  console.log(`Results: ${passed} passed, ${failed} failed`);
  process.exit(failed > 0 ? 1 : 0);
}).catch((error) => {
  console.error('Test runner error:', error);
  process.exit(1);
});
