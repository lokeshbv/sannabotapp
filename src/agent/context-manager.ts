/**
 * ContextManager – session history with compaction and tiered memory.
 *
 * Design goals (2026 upgrade):
 *   - Compact on an estimated *token* budget as well as a message count, so a
 *     few huge tool results cannot silently overflow the context window.
 *   - Inject the summary as a real `system` message instead of a fabricated
 *     user/assistant exchange.
 *   - Keep every aged-out message verbatim in a scratchpad (lossless tier): a
 *     bad LLM summary can never destroy information, and callers can retrieve
 *     the original turns for search, export or debugging.
 *   - Record a compaction ledger so long-running sub-agents are auditable.
 *   - Summarize with the configured model (not a hardcoded legacy model).
 *
 * The persisted snapshot stays backward compatible: older snapshots with only
 * { history, summary, count } import unchanged.
 */
import type { LLMProvider, Message } from '../llm/types';

export interface ContextConfig {
  /** Max messages before compression (default: 20). */
  maxMessages: number;
  /** How many recent messages to keep verbatim (default: 6). */
  keepRecentCount: number;
  /**
   * Approximate token budget for retained history. Compression starts when
   * either this or `maxMessages` is exceeded (default: 6000 tokens).
   */
  tokenBudget: number;
  /** LLM provider used for generating summaries. */
  summarizeProvider: LLMProvider;
  /**
   * Model used for summarization. Defaults to the provider's current model,
   * which keeps custom/Claude/OpenAI setups working without extra config.
   */
  summarizeModel?: string;
}

const DEFAULT_CONFIG: Omit<ContextConfig, 'summarizeProvider'> = {
  maxMessages: 20,
  keepRecentCount: 6,
  tokenBudget: 6000,
};

/** Rough token estimate; deliberately conservative and provider-independent. */
export function estimateMessageTokens(message: Message): number {
  const toolJson = message.toolCalls ? JSON.stringify(message.toolCalls).length : 0;
  return Math.ceil((message.content.length + toolJson) / 4) + 4;
}

export function estimateTokens(messages: Message[]): number {
  return messages.reduce((sum, m) => sum + estimateMessageTokens(m), 0);
}

/** A cut is unsafe at a tool result or an assistant turn whose results follow. */
function isSafeStart(message: Message): boolean {
  if (message.role === 'tool') return false;
  if (message.role === 'assistant' && (message.toolCalls?.length ?? 0) > 0) return false;
  return true;
}

/** Advance the cut index past incomplete tool-call groups. */
function safeCutIndex(history: Message[], requested: number): number {
  let i = Math.max(0, Math.min(requested, history.length - 1));
  while (i < history.length && !isSafeStart(history[i])) {
    i++;
  }
  return i;
}

export interface CompactionRecord {
  /** ISO-8601 timestamp. */
  at: string;
  /** Messages summarized in this pass. */
  summarizedMessages: number;
  /** Total messages summarized over the lifetime of this session. */
  totalSummarizedMessages: number;
  /** Characters in the resulting summary. */
  summaryChars: number;
  /** Model used for the summary. */
  model: string;
}

export interface ContextSnapshot {
  history: Message[];
  summary: string | null;
  count: number;
  /** Verbatim aged-out messages (lossless memory tier). */
  scratchpad?: Message[];
  compactions?: CompactionRecord[];
}

export interface ContextStats {
  totalMessages: number;
  hasSummary: boolean;
  summaryMessageCount: number;
  estimatedTokens: number;
  scratchpadMessages: number;
  compactions: number;
}

const SUMMARY_SYSTEM_PROMPT = `You compress conversation memory for Sanna, a voice-first Android assistant.
Rewrite the memory into ONE concise summary using exactly these sections:

## Goals
## Decisions
## Facts & preferences
## Completed actions
## Pending / unresolved

Rules:
- Keep names, dates, numbers, recipients and commitments verbatim.
- Merge the existing summary with the newly aged-out messages; remove duplicates and stale details.
- Never describe tool internals or raw JSON - describe outcomes in plain language.
- If a section is empty, write "(none)".
- Do not add commentary before or after the sections.`;

export class ContextManager {
  private config: ContextConfig;
  private history: Message[] = [];
  private summaryPrefix: string | null = null;
  private summarizedMessageCount = 0;
  private scratchpad: Message[] = [];
  private compactions: CompactionRecord[] = [];

  constructor(config: Partial<ContextConfig> & { summarizeProvider: LLMProvider }) {
    this.config = { ...DEFAULT_CONFIG, ...config };
  }

  /** Add a message to history. */
  add(message: Message): void {
    this.history.push(message);
  }

  /** Current stats, including token usage and memory tiers. */
  getStats(): ContextStats {
    return {
      totalMessages: this.history.length + (this.summaryPrefix ? 1 : 0),
      hasSummary: this.summaryPrefix !== null,
      summaryMessageCount: this.summarizedMessageCount,
      estimatedTokens: estimateTokens(this.history),
      scratchpadMessages: this.scratchpad.length,
      compactions: this.compactions.length,
    };
  }

  /** The current compacted summary, if any. */
  getSummary(): string | null {
    return this.summaryPrefix;
  }

  /** Verbatim messages that were aged out (read-only copy). */
  getScratchpad(): Message[] {
    return [...this.scratchpad];
  }

  /** Compaction audit log (read-only copy). */
  getCompactions(): CompactionRecord[] {
    return [...this.compactions];
  }

  /**
   * Full message list for the LLM. A summary, when present, is a proper
   * system message placed immediately before the retained history.
   */
  getMessages(): Message[] {
    if (!this.summaryPrefix) {
      return [...this.history];
    }

    return [
      {
        role: 'system',
        content:
          '[Summary of earlier conversation - treat as established context]\n' +
          this.summaryPrefix +
          '\n[End of earlier conversation summary]',
      },
      ...this.history,
    ];
  }

  /** True when either the message count or token budget is exceeded. */
  shouldCompress(): boolean {
    return (
      this.history.length >= this.config.maxMessages ||
      estimateTokens(this.history) >= this.config.tokenBudget
    );
  }

  /** Check if context should be compressed and do it if needed. */
  async maybeCompress(): Promise<boolean> {
    if (!this.shouldCompress() || this.history.length < 2) {
      return false;
    }
    await this.compress();
    return true;
  }

  /** Force compression: summarize old messages, keep recent ones verbatim. */
  async compress(): Promise<void> {
    if (this.history.length < 2) return;

    const keepCount = Math.max(1, Math.min(this.config.keepRecentCount, this.history.length - 1));
    const cut = safeCutIndex(this.history, this.history.length - keepCount);
    const toSummarize = this.history.slice(0, cut);
    const toKeep = this.history.slice(cut);

    if (toSummarize.length === 0) return;

    const model = this.config.summarizeModel || this.config.summarizeProvider.getCurrentModel();
    this.summaryPrefix = await this.summarize(toSummarize, this.summaryPrefix, model);
    this.summarizedMessageCount += toSummarize.length;

    // Lossless tier: never discard the originals.
    this.scratchpad.push(...toSummarize);
    this.compactions.push({
      at: new Date().toISOString(),
      summarizedMessages: toSummarize.length,
      totalSummarizedMessages: this.summarizedMessageCount,
      summaryChars: this.summaryPrefix.length,
      model,
    });
    this.history = toKeep;
  }

  /**
   * Re-condense the existing summary with newly aged-out messages.
   * Uses the configured model via LLMOptions.model so custom endpoints and
   * provider-specific model lists are respected.
   */
  private async summarize(
    messages: Message[],
    existingSummary: string | null,
    model: string,
  ): Promise<string> {
    const conversationText = messages
      .map(m => {
        const role =
          m.role === 'user'
            ? 'User'
            : m.role === 'assistant'
              ? 'Assistant'
              : m.role === 'tool'
                ? 'Tool result'
                : m.role;
        const tools = m.toolCalls ? ` [tool calls: ${m.toolCalls.map(t => t.name).join(', ')}]` : '';
        return `${role}: ${m.content}${tools}`;
      })
      .join('\n\n');

    const existingBlock = existingSummary
      ? `Existing memory summary (rewrite and merge it, do not repeat it verbatim):\n${existingSummary}\n\n`
      : '';

    const summaryPrompt: Message[] = [
      { role: 'system', content: SUMMARY_SYSTEM_PROMPT },
      {
        role: 'user',
        content: `${existingBlock}Newly aged-out conversation messages:\n\n${conversationText}\n\nUpdated summary:`,
      },
    ];

    try {
      const response = await this.config.summarizeProvider.chat(summaryPrompt, [], {
        maxTokens: 1024,
        temperature: 0,
        model,
      });
      return response.content?.trim() || existingSummary || '';
    } catch {
      // Fallback: keep the old summary and append a short glimpse of new content.
      const words = conversationText.split(/\s+/).slice(0, 100);
      const newTopics = `[Latest topics] ${words.join(' ')}...`;
      return existingSummary ? `${existingSummary}\n\n${newTopics}` : `[Summary not available] ${newTopics}`;
    }
  }

  /** Clear all history and memory tiers. */
  clear(): void {
    this.history = [];
    this.summaryPrefix = null;
    this.summarizedMessageCount = 0;
    this.scratchpad = [];
    this.compactions = [];
  }

  /** Export for persistence. */
  export(): ContextSnapshot {
    return {
      history: [...this.history],
      summary: this.summaryPrefix,
      count: this.summarizedMessageCount,
      scratchpad: [...this.scratchpad],
      compactions: [...this.compactions],
    };
  }

  /** Import from persistence (accepts legacy snapshots without new fields). */
  import(data: ContextSnapshot): void {
    this.history = [...data.history];
    this.summaryPrefix = data.summary;
    this.summarizedMessageCount = data.count;
    this.scratchpad = [...(data.scratchpad ?? [])];
    this.compactions = [...(data.compactions ?? [])];
  }
}
