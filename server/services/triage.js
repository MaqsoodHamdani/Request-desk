// Gathers facts from the database, runs the pure rules, and asks the optional
// model only to fill a gap: a category when the rules find none (T3).
import { detectHazard } from '../domain/safety-rules.js';
import { categorise, CATEGORY_KEYS, isCategory } from '../domain/categories.js';
import { score } from '../domain/scoring.js';
import { shortSummary } from '../domain/text.js';
import { REPEAT_WINDOW_DAYS } from '../domain/weights.js';

const DAY = 86400_000;
export const RULES_ONLY_NOTE = 'Ranked by rules only (suggestion service unavailable)';

export function makeTriage({ repos, llm, llmTimeoutMs = 5000 }) {
  /** @returns {Promise<{category: string, summary: string|null} | {failure: string} | null>} null = no model */
  async function suggest(text) {
    let timer;
    try {
      const out = await Promise.race([
        llm.suggestCategory({ text, categories: CATEGORY_KEYS }),
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(Object.assign(new Error('timed out'), { code: 'timeout' })), llmTimeoutMs);
        }),
      ]);
      if (!out || !isCategory(out.category)) return { failure: 'invalid_response' };
      const summary = typeof out.summary === 'string' && out.summary.trim() ? shortSummary(out.summary) : null;
      return { category: out.category, summary };
    } catch (err) {
      if (err?.code === 'not_configured') return null;
      return { failure: err?.code || 'error' };
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * Level, score and reasons for a request whose category is known. Synchronous,
   * no model: used at intake and when a fact changes (re-ranking).
   */
  function rank({ text, category, propertyId, tenantId, receivedAt, excludeId = null }) {
    const hazard = detectHazard(text);
    const tenant = tenantId ? repos.tenants.get(tenantId) : null;

    let repeatDaysAgo = null;
    if (propertyId) {
      const until = new Date(receivedAt);
      const prev = repos.requests.findRepeat({
        propertyId, category, excludeId,
        since: new Date(until - REPEAT_WINDOW_DAYS * DAY).toISOString(),
        until: until.toISOString(),
      });
      if (prev) repeatDaysAgo = Math.floor((until - new Date(prev)) / DAY);
    }

    const s = score({
      category, text, repeatDaysAgo,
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
    let category = categorise(text);
    let categorySource = 'rules';
    let summary = null;
    let triageNote = null;
    let modelFailure = null;

    if (category === 'general') {
      const s = await suggest(text);
      if (s?.failure) {
        triageNote = RULES_ONLY_NOTE;
        modelFailure = s.failure;
      } else if (s) {
        if (s.category !== 'general') {
          category = s.category;
          categorySource = 'model';
        }
        summary = s.summary;
      }
    }

    return {
      category, categorySource, triageNote, modelFailure,
      summary: summary ?? shortSummary(text),
      ...rank({ text, category, propertyId, tenantId, receivedAt }),
    };
  }

  return { triage, rank };
}
