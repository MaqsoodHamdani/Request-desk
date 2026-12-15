// Ranks a request. Who sets the level, in order:
//   1. danger words: always Emergency, nothing automatic can lower it
//   2. AI, when it is configured and answers properly in time
//   3. the keyword score
// The keyword score is always worked out, because it orders requests within a level.
import { detectHazard } from '../domain/safety-rules.js';
import { categorise, CATEGORY_KEYS, isCategory } from '../domain/categories.js';
import { score } from '../domain/scoring.js';
import { shortSummary } from '../domain/text.js';
import { LEVELS, REPEAT_WINDOW_DAYS } from '../domain/weights.js';

const DAY = 86400_000;
export const RULES_ONLY_NOTE = 'Ranked by keyword rules (AI unavailable)';

export function makeTriage({ repos, llm, llmTimeoutMs = 5000 }) {
  /** @returns {Promise<{level, category, summary, reason} | {failure: string} | null>} null = no AI configured */
  async function analyse(input) {
    let timer;
    try {
      const out = await Promise.race([
        llm.analyse({ ...input, categories: CATEGORY_KEYS, levels: LEVELS }),
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(Object.assign(new Error('timed out'), { code: 'timeout' })), llmTimeoutMs);
        }),
      ]);
      if (!out || !LEVELS.includes(out.level) || !isCategory(out.category)
        || typeof out.summary !== 'string' || typeof out.reason !== 'string') return { failure: 'invalid_response' };
      return { ...out, summary: shortSummary(out.summary), reason: shortSummary(out.reason, 160) };
    } catch (err) {
      if (err?.code === 'not_configured') return null;
      return { failure: err?.code || 'error' };
    } finally {
      clearTimeout(timer);
    }
  }

  function repeatDaysAgo({ propertyId, category, receivedAt, excludeId = null }) {
    if (!propertyId) return null;
    const until = new Date(receivedAt);
    const prev = repos.requests.findRepeat({
      propertyId, category, excludeId,
      since: new Date(until - REPEAT_WINDOW_DAYS * DAY).toISOString(),
      until: until.toISOString(),
    });
    return prev ? Math.floor((until - new Date(prev)) / DAY) : null;
  }

  /**
   * Level, score and reasons from the rules alone. Synchronous: used at intake
   * and when a fact changes (re-ranking).
   */
  function rank({ text, category, propertyId, tenantId, receivedAt, excludeId = null }) {
    const hazard = detectHazard(text);
    const tenant = tenantId ? repos.tenants.get(tenantId) : null;
    const s = score({
      category, text,
      repeatDaysAgo: repeatDaysAgo({ propertyId, category, receivedAt, excludeId }),
      tenantFlag: Boolean(tenant?.priorityFlag),
      tenantFlagReason: tenant?.priorityReason ?? null,
    });
    return {
      level: hazard ? 'emergency' : s.level,
      levelSource: hazard ? 'safety_rule' : 'score',
      safetyHazard: hazard?.hazard ?? null,
      baseScore: s.baseScore,
      // A safety rule is not points: it sets the level outright.
      reasons: hazard ? [{ text: hazard.reason, points: null }, ...s.reasons] : s.reasons,
    };
  }

  /** Full triage for a new request. */
  async function triage({ text, propertyId, tenantId, receivedAt }) {
    const keywordCategory = categorise(text);
    const ai = await analyse({
      text,
      tenantFlagged: Boolean(tenantId && repos.tenants.get(tenantId)?.priorityFlag),
      repeatIssue: repeatDaysAgo({ propertyId, category: keywordCategory, receivedAt }) !== null,
    });
    const useAi = Boolean(ai && !ai.failure);

    // AI's "general" means it found nothing better, so a keyword match still wins.
    const category = useAi && ai.category !== 'general' ? ai.category : keywordCategory;
    const ranked = rank({ text, category, propertyId, tenantId, receivedAt });
    if (useAi && ranked.levelSource !== 'safety_rule') {
      ranked.level = ai.level;
      ranked.levelSource = 'model';
    }

    return {
      ...ranked,
      category,
      categorySource: useAi && ai.category !== 'general' ? 'model' : 'rules',
      levelReason: ranked.levelSource === 'model' ? ai.reason : null,
      summary: (useAi && ai.summary) || shortSummary(text),
      triageNote: ai?.failure ? RULES_ONLY_NOTE : null,
      modelFailure: ai?.failure ?? null,
    };
  }

  return { triage, rank };
}
