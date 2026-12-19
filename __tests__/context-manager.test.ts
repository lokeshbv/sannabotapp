import {
  ContextManager,
  estimateTokens,
  type ContextSnapshot,
} from '../src/agent/context-manager';
import type { LLMOptions, LLMProvider, Message } from '../src/llm/types';

class FakeProvider implements LLMProvider {
  model = 'test-summarizer';
  calls: Array<{ messages: Message[]; options?: LLMOptions }> = [];
  fail = false;
  summary = '## Goals\n- Remember the milk';

  async chat(messages: Message[], _tools: unknown, options?: LLMOptions) {
    this.calls.push({ messages, options });
    if (this.fail) throw new Error('provider down');
    return {
      content: this.summary,
      toolCalls: [],
      finishReason: 'stop' as const,
      usage: { promptTokens: 10, completionTokens: 5, totalTokens: 15 },
    };
  }

  getCurrentModel() {
    return this.model;
  }

  async testConnection() {
    return { success: true, response: 'ok' };
  }
}

const longMessage = (n: number): Message => ({
  role: 'user',
  content: `message ${n} ` + 'x'.repeat(120),
});

describe('ContextManager', () => {
  it('estimates tokens from content and tool calls', () => {
    expect(estimateTokens([{ role: 'user', content: 'abcd' }])).toBe(5);
    expect(
      estimateTokens([
        {
          role: 'assistant',
          content: 'ok',
          toolCalls: [
            { id: '1', type: 'function', name: 'sms', arguments: { to: '123' } },
          ],
        },
      ]),
    ).toBeGreaterThan(5);
  });

  it('injects the summary as a system message, not a fake user turn', async () => {
    const provider = new FakeProvider();
    const cm = new ContextManager({
      summarizeProvider: provider,
      maxMessages: 3,
      keepRecentCount: 1,
      tokenBudget: 100000,
    });
    for (let i = 0; i < 3; i++) cm.add(longMessage(i));
    await cm.maybeCompress();

    const messages = cm.getMessages();
    expect(messages[0].role).toBe('system');
    expect(messages[0].content).toContain('Remember the milk');
    expect(messages.slice(1)).toEqual([{ role: 'user', content: longMessage(2).content }]);
  });

  it('compresses on token budget even when the message count is small', async () => {
    const provider = new FakeProvider();
    const cm = new ContextManager({
      summarizeProvider: provider,
      maxMessages: 100,
      keepRecentCount: 1,
      tokenBudget: 40,
    });
    cm.add({ role: 'user', content: 'y'.repeat(200) });
    cm.add({ role: 'assistant', content: 'ok' });

    expect(cm.shouldCompress()).toBe(true);
    expect(await cm.maybeCompress()).toBe(true);
    expect(cm.getStats().hasSummary).toBe(true);
    expect(cm.getStats().scratchpadMessages).toBe(1);
  });

  it('keeps aged-out messages verbatim in the scratchpad and logs compactions', async () => {
    const provider = new FakeProvider();
    const cm = new ContextManager({
      summarizeProvider: provider,
      maxMessages: 3,
      keepRecentCount: 1,
      tokenBudget: 100000,
    });
    const originals = [longMessage(0), longMessage(1)];
    originals.forEach(m => cm.add(m));
    cm.add(longMessage(2));
    await cm.compress();

    expect(cm.getScratchpad()).toEqual(originals);
    const ledger = cm.getCompactions();
    expect(ledger).toHaveLength(1);
    expect(ledger[0].summarizedMessages).toBe(2);
    expect(ledger[0].model).toBe('test-summarizer');
    expect(provider.calls[0].options).toMatchObject({
      maxTokens: 1024,
      temperature: 0,
      model: 'test-summarizer',
    });
    expect(provider.calls[0].messages[0].role).toBe('system');
  });

  it('uses an explicitly configured summarization model', async () => {
    const provider = new FakeProvider();
    const cm = new ContextManager({
      summarizeProvider: provider,
      summarizeModel: 'cheap-model',
      maxMessages: 2,
      keepRecentCount: 1,
    });
    cm.add(longMessage(0));
    cm.add(longMessage(1));
    await cm.compress();
    expect(provider.calls[0].options?.model).toBe('cheap-model');
  });

  it('does not start retained history with an orphaned tool result', async () => {
    const provider = new FakeProvider();
    const cm = new ContextManager({
      summarizeProvider: provider,
      maxMessages: 3,
      keepRecentCount: 1,
    });
    cm.add({ role: 'user', content: 'send it' });
    cm.add({
      role: 'assistant',
      content: '',
      toolCalls: [{ id: '1', type: 'function', name: 'sms', arguments: {} }],
    });
    cm.add({ role: 'tool', content: 'sent', toolCallId: '1' });
    cm.add({ role: 'user', content: 'thanks' });
    await cm.compress();

    const kept = cm.export().history;
    expect(kept[0].role).toBe('user');
    expect(kept[0].content).toBe('thanks');
  });

  it('falls back safely when summarization fails', async () => {
    const provider = new FakeProvider();
    provider.fail = true;
    const cm = new ContextManager({
      summarizeProvider: provider,
      maxMessages: 2,
      keepRecentCount: 1,
    });
    cm.add({ role: 'user', content: 'alpha beta' });
    cm.add({ role: 'assistant', content: 'gamma' });
    await cm.compress();
    expect(cm.getSummary()).toContain('[Summary not available]');
    expect(cm.getScratchpad()).toHaveLength(1);
  });

  it('round-trips a snapshot and imports legacy snapshots', () => {
    const provider = new FakeProvider();
    const cm = new ContextManager({ summarizeProvider: provider });
    cm.add({ role: 'user', content: 'hello' });
    const snapshot: ContextSnapshot = cm.export();
    const restored = new ContextManager({ summarizeProvider: provider });
    restored.import(snapshot);
    expect(restored.export()).toEqual(snapshot);

    restored.import({ history: [{ role: 'user', content: 'legacy' }], summary: null, count: 0 });
    expect(restored.getStats().scratchpadMessages).toBe(0);
    expect(restored.getStats().compactions).toBe(0);
  });
});
