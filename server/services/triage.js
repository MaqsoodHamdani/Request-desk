// Ranks a request. Who sets the level, in order:
//   1. danger words: always Emergency, nothing automatic can lower it
//   2. AI, when it is configured and answers properly in time
//   3. the keyword score
// When the ranking is unsure, the request still gets a priority (the higher of the two) and is marked "Needs a check".
// The keyword score is always worked out, because it orders requests within a level.
import { detectHazard } from '../domain/safety-rules.js';
import { matchCategory, CATEGORY_KEYS, isCategory } from '../domain/categories.js';
import { score } from '../domain/scoring.js';
import { shortSummary } from '../domain/text.js';
import { CONFIDENCE_LIMIT, LEVELS, REPEAT_WINDOW_DAYS } from '../domain/weights.js';

const DAY = 86400_000;
const rankOf = (level) => LEVELS.indexOf(level); // 0 is the highest
const name = (level) => level[0].toUpperCase() + level.slice(1);
export const RULES_ONLY_NOTE = 'Ranked by keyword rules (AI unavailable)';

export function makeTriage({ repos, llm, llmTimeoutMs = 5000 }) {
  /** @returns {Promise<{level, category, confidence} | {failure: string} | null>} null = no AI configured */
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
        || !(out.confidence >= 0 && out.confidence <= 100)) return { failure: 'invalid_response' };
      return { ...out, confidence: Math.round(out.confidence) };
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

  /** Full triage for a new request. unread: a photo or voice message without words, so there is nothing to ask AI. */
  async function triage({ text, unread = false, propertyId, tenantId, receivedAt }) {
    const matched = matchCategory(text);
    const keywordCategory = matched ?? 'general';
    const ai = unread ? null : await analyse({
      text,
      tenantFlagged: Boolean(tenantId && repos.tenants.get(tenantId)?.priorityFlag),
      repeatIssue: repeatDaysAgo({ propertyId, category: keywordCategory, receivedAt }) !== null,
    });
    const useAi = Boolean(ai && !ai.failure);

    // What the keywords say on their own, with their own category.
    const words = rank({ text, category: keywordCategory, propertyId, tenantId, receivedAt });
    const understood = Boolean(matched || words.safetyHazard);

    // Two levels apart, with a real keyword behind it, means one of the two misread the message.
    const tooLow = useAi && understood && rankOf(ai.level) - rankOf(words.level) >= 2;
    // Danger words decide on their own, so it does not matter how sure AI is.
    const unsure = useAi && !words.safetyHazard && ai.confidence < CONFIDENCE_LIMIT;
    const needsCheck = unread ? 'The app can\'t look at photos, videos or voice messages'
      : tooLow ? `AI says ${name(ai.level)}, the keywords say ${name(words.level)}`
      : unsure ? `AI is only ${ai.confidence}% sure`
        : !useAi && !understood ? 'No keyword matched this message' : null;

    // In doubt the higher priority wins, and danger words always do.
    const aiRanks = useAi && !words.safetyHazard && !tooLow && !(unsure && rankOf(words.level) < rankOf(ai.level));
    // AI's "general" means it found nothing better, so a keyword match still wins.
    const aiCategory = useAi && ai.category !== 'general' && (aiRanks || Boolean(words.safetyHazard));
    const category = aiCategory ? ai.category : keywordCategory;
    const ranked = category === keywordCategory ? words : rank({ text, category, propertyId, tenantId, receivedAt });

    return {
      ...ranked,
      ...(aiRanks && { level: ai.level, levelSource: 'model' }),
      category,
      categorySource: aiCategory ? 'model' : 'rules',
      aiConfidence: useAi ? ai.confidence : null,
      needsCheck,
      summary: shortSummary(text),
      triageNote: ai?.failure ? RULES_ONLY_NOTE : null,
      modelFailure: ai?.failure ?? null,
    };
  }

  return { triage, rank };
}
