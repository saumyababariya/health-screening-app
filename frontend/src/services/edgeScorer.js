/**
 * Client-Side Edge Scorer Service.
 * Evaluates the frozen v2 ML models + rules directly on the client (offline).
 * Provides provisional estimates with exact server parity when offline.
 */
import { createScorer, EdgeScoreError } from '../edge/index.js';
import edgeModels from '../edge/edge_models.json' with { type: 'json' };

let scorer = null;

export function getScorer() {
  if (!scorer) {
    scorer = createScorer(edgeModels);
  }
  return scorer;
}

/**
 * Computes provisional offline prediction using client-side edge models.
 * @param {Object} screeningData Form data or canonical screening payload
 * @returns {Object|null} Mapped cards { hypertension, diabetes, cvd, meta } or null on failure
 */
export function evaluateEdgeRisk(screeningData) {
  if (!screeningData) return null;
  try {
    const s = getScorer();
    return s.score(screeningData);
  } catch (err) {
    if (err instanceof EdgeScoreError) {
      console.warn('[EdgeScorer] Edge score evaluation error:', err.code, err.message);
    } else {
      console.warn('[EdgeScorer] Error during edge risk evaluation:', err);
    }
    return null;
  }
}

export { EdgeScoreError };
