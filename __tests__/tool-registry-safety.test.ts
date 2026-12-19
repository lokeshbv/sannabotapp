import { ToolRegistry } from '../src/agent/tool-registry';
import { successResult, type Tool, type ToolResult } from '../src/tools/types';

class SpyTool implements Tool {
  calls: Array<Record<string, unknown>> = [];
  constructor(private readonly toolName: string) {}
  name() {
    return this.toolName;
  }
  description() {
    return 'test tool';
  }
  parameters() {
    return {};
  }
  async execute(args: Record<string, unknown>): Promise<ToolResult> {
    this.calls.push(args);
    return successResult('done');
  }
}

describe('ToolRegistry safety gate', () => {
  it('denies sensitive actions in background contexts by default', async () => {
    const registry = new ToolRegistry();
    const sms = new SpyTool('send_sms');
    registry.register(sms);

    const result = await registry.execute('send_sms', {
      phone_number: '+15551234',
      message: 'hi',
    });

    expect(result.isError).toBe(true);
    expect(result.forLLM).toContain('Blocked by safety policy');
    expect(sms.calls).toHaveLength(0);
  });

  it('runs a sensitive action only after explicit approval', async () => {
    const registry = new ToolRegistry();
    const sms = new SpyTool('send_sms');
    registry.register(sms);

    const confirm = jest.fn(async () => true);
    registry.setSafety('interactive', confirm);
    const approved = await registry.execute('send_sms', {
      phone_number: '+15551234',
      message: 'hi',
    });

    expect(confirm).toHaveBeenCalledTimes(1);
    expect(approved.isError).toBe(false);
    expect(sms.calls).toHaveLength(1);
  });

  it('does not execute and does not retry when the user declines', async () => {
    const registry = new ToolRegistry();
    const sms = new SpyTool('send_sms');
    registry.register(sms);
    registry.setSafety('interactive', async () => false);

    const result = await registry.execute('send_sms', { message: 'hi' });

    expect(result.isError).toBe(true);
    expect(result.forLLM).toContain('did NOT approve');
    expect(result.forLLM).toContain('Do not retry');
    expect(sms.calls).toHaveLength(0);
  });

  it('denies sensitive actions in interactive mode without a confirm function', async () => {
    const registry = new ToolRegistry();
    const call = new SpyTool('intent');
    registry.register(call);
    registry.setSafety('interactive');

    const result = await registry.execute('intent', { action: 'android.intent.action.CALL', uri: 'tel:123' });
    expect(result.isError).toBe(true);
    expect(call.calls).toHaveLength(0);
  });

  it('blocks off-limits apps even after approval', async () => {
    const registry = new ToolRegistry();
    const accessibility = new SpyTool('accessibility');
    registry.register(accessibility);
    registry.setSafety('interactive', async () => true);

    const result = await registry.execute('accessibility', {
      package_name: 'com.google.android.apps.walletnfcrel',
      goal: 'pay',
    });
    expect(result.isError).toBe(true);
    expect(result.forLLM).toContain('off-limits');
    expect(accessibility.calls).toHaveLength(0);
  });

  it('allows safe tools without confirmation', async () => {
    const registry = new ToolRegistry();
    const dt = new SpyTool('datetime');
    registry.register(dt);

    const result = await registry.execute('datetime', {});
    expect(result.isError).toBe(false);
    expect(dt.calls).toHaveLength(1);
  });
});
