import type { Repositories } from '../db/repos/index.js';

/** The Trader rung that cuts market prices by 10 (`market_discount`). */
export const MARKET_DISCOUNT_RESEARCH_ID = 'tech_forward_buying';

/**
 * Gives a crew a market-price cut. No held location pays `market_discount` since the Exchange
 * became the Courtroom (2026-10-18), so the tests that exercise the cut take it off research.
 */
export function grantMarketDiscount(repos: Repositories, baseId: string): void {
  const base = repos.bases.findById(baseId);
  if (!base) throw new Error('grantMarketDiscount: no such crew');
  const technologies = [...new Set([...base.research.technologies, MARKET_DISCOUNT_RESEARCH_ID])];
  repos.bases.updateResearch(baseId, { ...base.research, technologies });
}
