import type { UserMessage as SDKUserMessage } from '@tencent-ai/agent-sdk';

import { MessageChannel } from '@/providers/codebuddy/runtime/CodebuddyMessageChannel';

function buildTextMessage(text: string): SDKUserMessage {
  return {
    type: 'user',
    message: {
      role: 'user',
      content: [{ type: 'text', text }],
    },
    parent_tool_use_id: null,
    session_id: '',
  } as SDKUserMessage;
}

function buildImageMessage(text: string): SDKUserMessage {
  return {
    type: 'user',
    message: {
      role: 'user',
      content: [
        { type: 'text', text },
        { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'abc123' } },
      ],
    },
    parent_tool_use_id: null,
    session_id: '',
  } as SDKUserMessage;
}

describe('MessageChannel', () => {
  it('enqueues and yields text messages', async () => {
    const channel = new MessageChannel();
    const message = buildTextMessage('Hello');

    channel.enqueue(message);

    const iterator = channel[Symbol.asyncIterator]();
    const result = await iterator.next();

    expect(result.done).toBe(false);
    expect((result.value as SDKUserMessage).message.content).toEqual('Hello');
  });

  it('enqueues multiple messages and yields them sequentially', async () => {
    const channel = new MessageChannel();
    channel.enqueue(buildTextMessage('First'));
    channel.enqueue(buildTextMessage('Second'));

    const iterator = channel[Symbol.asyncIterator]();

    const result1 = await iterator.next();
    expect(result1.done).toBe(false);
    expect((result1.value as SDKUserMessage).message.content).toEqual('First');

    channel.onTurnComplete();

    const result2 = await iterator.next();
    expect(result2.done).toBe(false);
    expect((result2.value as SDKUserMessage).message.content).toEqual('Second');
  });

  it('merges text messages when turn is active', async () => {
    const channel = new MessageChannel();
    channel.enqueue(buildTextMessage('First'));

    const iterator = channel[Symbol.asyncIterator]();
    await iterator.next(); // turnActive becomes true

    channel.enqueue(buildTextMessage('Second')); // merged because turn is active
    channel.enqueue(buildTextMessage('Third')); // merged again

    channel.onTurnComplete();

    const result = await iterator.next();
    expect(result.done).toBe(false);
    expect((result.value as SDKUserMessage).message.content).toEqual('Second\n\nThird');
  });

  it('handles attachment messages separately', async () => {
    const warnings: string[] = [];
    const channel = new MessageChannel((msg) => warnings.push(msg));

    channel.enqueue(buildImageMessage('Hello with image'));

    const iterator = channel[Symbol.asyncIterator]();
    const result = await iterator.next();

    expect(result.done).toBe(false);
    const content = (result.value as SDKUserMessage).message.content;
    expect(Array.isArray(content)).toBe(true);
    expect((content as any[]).length).toBe(2);
  });

  it('closes and stops iteration', async () => {
    const channel = new MessageChannel();
    channel.enqueue(buildTextMessage('Hello'));

    const iterator = channel[Symbol.asyncIterator]();
    await iterator.next();

    channel.close();

    const result = await iterator.next();
    expect(result.done).toBe(true);
  });

  it('throws when enqueueing after close', () => {
    const channel = new MessageChannel();
    channel.close();

    expect(() => channel.enqueue(buildTextMessage('Hello'))).toThrow('MessageChannel is closed');
  });

  it('tracks queue length', () => {
    const channel = new MessageChannel();
    expect(channel.getQueueLength()).toBe(0);

    channel.enqueue(buildTextMessage('First'));
    expect(channel.getQueueLength()).toBe(1); // queued because no consumer

    channel.enqueue(buildTextMessage('Second'));
    expect(channel.getQueueLength()).toBe(2); // both queued
  });

  it('sets and uses session ID', async () => {
    const channel = new MessageChannel();
    channel.setSessionId('test-session-123');

    channel.enqueue(buildTextMessage('Hello'));

    const iterator = channel[Symbol.asyncIterator]();
    const result = await iterator.next();

    expect(result.done).toBe(false);
    expect((result.value as SDKUserMessage).session_id).toBe('test-session-123');
  });

  it('warns when queue is full', () => {
    const warnings: string[] = [];
    const channel = new MessageChannel((msg) => warnings.push(msg));

    for (let i = 0; i < 10; i++) {
      channel.enqueue(buildTextMessage(`Message ${i}`));
    }

    expect(warnings.some(w => w.includes('Queue full'))).toBe(true);
  });

  it('resets to initial state', () => {
    const channel = new MessageChannel();
    channel.enqueue(buildTextMessage('Hello'));
    channel.close();

    channel.reset();

    expect(channel.isClosed()).toBe(false);
    expect(channel.getQueueLength()).toBe(0);
    expect(channel.isTurnActive()).toBe(false);
  });
});
