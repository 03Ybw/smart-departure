// Independently invented test routes. Never copied from a provider response.
export function syntheticItinerary({ seconds = 1500, walk = 120, transfers = 0, label = '합성 경로' } = {}) {
  const firstWalk = Math.floor(walk / 2), riding = seconds - walk, count = transfers + 1;
  return {
    totalTime: seconds, totalWalkTime: walk, transferCount: transfers,
    legs: [
      { mode: 'WALK', sectionTime: firstWalk, start: { name: '합성 출발 장소' }, end: { name: '합성 승차 지점 0' } },
      ...Array.from({ length: count }, (_, index) => ({
        mode: index % 2 === 0 ? 'BUS' : 'SUBWAY', route: `${label} ${index + 1}호`, service: 1,
        sectionTime: index === count - 1 ? riding - Math.floor(riding / count) * index : Math.floor(riding / count),
        start: { name: `합성 승차 지점 ${index}` }, end: { name: `합성 승차 지점 ${index + 1}` },
      })),
      { mode: 'WALK', sectionTime: walk - firstWalk, start: { name: `합성 승차 지점 ${count}` }, end: { name: '합성 도착 장소' } },
    ],
  };
}
export const syntheticMultipleRoutes = { metaData: { plan: { itineraries: [
  syntheticItinerary({ seconds: 2280, walk: 660, transfers: 0, label: '합성 들꽃' }),
  syntheticItinerary({ seconds: 1500, walk: 360, transfers: 1, label: '합성 바다' }),
  syntheticItinerary({ seconds: 1920, walk: 240, transfers: 1, label: '합성 나무' }),
  syntheticItinerary({ seconds: 1500, walk: 300, transfers: 0, label: '합성 구름' }),
  syntheticItinerary({ seconds: 1500, walk: 240, transfers: 0, label: '합성 햇살' }),
] } } };
