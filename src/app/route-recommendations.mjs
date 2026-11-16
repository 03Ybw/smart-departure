import { estimateDeparture } from './departure-estimate.mjs';

export function compareRecommendations(first, second) {
  return Date.parse(second.estimatedDepartureDateTime) - Date.parse(first.estimatedDepartureDateTime)
    || first.transferCount - second.transferCount
    || first.totalWalkTime - second.totalWalkTime
    || first.providerIndex - second.providerIndex;
}

export function createRouteRecommendations(routes, targetArrivalDateTime) {
  return routes.flatMap(route => {
    try { return [{ ...route, ...estimateDeparture(targetArrivalDateTime, route.totalDurationSeconds) }]; }
    catch { return []; } // A candidate outside the supported date range does not discard others.
  }).sort(compareRecommendations);
}

// Validate every candidate before any card or departure time is displayed.
export function isRecommendationResponse(data, expectedTarget) {
  try {
    const recommendations = data?.recommendations;
    if (data?.targetArrivalDateTime !== expectedTarget || !Array.isArray(recommendations) || recommendations.length < 1 || recommendations.length > 5) return false;
    const indices = new Set();
    const text = value => typeof value === 'string' && value.trim().length > 0;
    const seconds = value => Number.isSafeInteger(value) && value >= 0;
    for (const [index, item] of recommendations.entries()) {
      if (!item || !Number.isSafeInteger(item.providerIndex) || item.providerIndex < 0 || item.providerIndex > 4 || indices.has(item.providerIndex)
        || !seconds(item.totalDurationSeconds) || item.totalDurationSeconds === 0 || !seconds(item.totalWalkTime) || item.totalWalkTime > item.totalDurationSeconds
        || !seconds(item.transferCount) || !Array.isArray(item.legs) || !item.legs.length) return false;
      indices.add(item.providerIndex);
      if (item.legs.some(leg => !leg || !['WALK', 'BUS', 'SUBWAY'].includes(leg.mode) || !seconds(leg.sectionTime) || !text(leg.start) || !text(leg.end)
        || (leg.mode !== 'WALK' && !text(leg.route)) || (leg.route !== null && typeof leg.route !== 'string') || ![null, 0, 1].includes(leg.service))
        || !item.legs.some(leg => leg.mode === 'BUS' || leg.mode === 'SUBWAY')) return false;
      if (JSON.stringify(item.modes) !== JSON.stringify([...new Set(item.legs.map(leg => leg.mode))])) return false;
      const estimate = estimateDeparture(expectedTarget, item.totalDurationSeconds);
      if (item.estimatedDepartureDateTime !== estimate.estimatedDepartureDateTime || item.displayDepartureDateTime !== estimate.displayDepartureDateTime
        || item.estimateBasis !== estimate.estimateBasis || JSON.stringify(item.limitations) !== JSON.stringify(estimate.limitations)) return false;
      if (index > 0 && compareRecommendations(recommendations[index - 1], item) > 0) return false;
    }
    return true;
  } catch { return false; }
}

export function selectRecommendation(state, providerIndex) {
  if (!state.result?.recommendations?.some(item => item.providerIndex === providerIndex)) return state;
  return { ...state, selectedProviderIndex: providerIndex };
}
