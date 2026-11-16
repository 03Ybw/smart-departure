import test from 'node:test';
import assert from 'node:assert/strict';
import { selectSupportedRoutes } from '../src/api/select-route.mjs';
import { createRouteRecommendations, isRecommendationResponse, selectRecommendation } from '../src/app/route-recommendations.mjs';
import { createJourneyState, changeJourneyInput, choosePlace } from '../src/app/place-selection.mjs';
import { syntheticItinerary, syntheticMultipleRoutes } from './fixtures/multiple-routes.mjs';
const target = '2026-11-16T13:50:00+09:00';
const response = entries => ({ metaData: { plan: { itineraries: entries } } });
const recommendations = (data = syntheticMultipleRoutes, at = target) => createRouteRecommendations(selectSupportedRoutes(data), at);
const dto = () => ({ targetArrivalDateTime: target, recommendations: recommendations() });

test('유효 경로 5개를 원본 인덱스·노선·구간 정보로 모두 추출', () => {
  const routes = selectSupportedRoutes(syntheticMultipleRoutes);
  assert.deepEqual(routes.map(route => route.providerIndex), [0, 1, 2, 3, 4]);
  assert.equal(routes[1].totalDurationSeconds, 1500); assert.equal(routes[1].totalWalkTime, 360); assert.equal(routes[1].transferCount, 1);
  assert.deepEqual(routes[1].modes, ['WALK', 'BUS', 'SUBWAY']);
  assert.equal(routes[1].legs[1].route, '합성 바다 1호');
  assert.equal(routes[1].legs[1].start, '합성 승차 지점 0'); assert.equal(routes[1].legs[1].end, '합성 승차 지점 1');
});
test('단일 경로도 같은 배열 응답과 프런트엔드 검증으로 처리', () => {
  const entries = recommendations(response([syntheticItinerary()]));
  assert.equal(entries.length, 1); assert.equal(entries[0].providerIndex, 0);
  assert.equal(isRecommendationResponse({ targetArrivalDateTime: target, recommendations: entries }, target), true);
});
test('필수 데이터 누락·미지원·null 후보는 해당 후보만 제외', () => {
  const data = structuredClone(syntheticMultipleRoutes);
  data.metaData.plan.itineraries[0] = null; data.metaData.plan.itineraries[2].legs[1].mode = 'TRAIN'; delete data.metaData.plan.itineraries[3].legs[0].sectionTime;
  assert.deepEqual(selectSupportedRoutes(data).map(route => route.providerIndex), [1, 4]);
  assert.deepEqual(recommendations(data).map(route => route.providerIndex), [4, 1]);
});
test('모두 유효하지 않음·빈 경로·누락 응답은 기존 오류 코드 유지', () => {
  const data = structuredClone(syntheticMultipleRoutes); for (const entry of data.metaData.plan.itineraries) delete entry.totalTime;
  assert.throws(() => selectSupportedRoutes(data), error => error.code === 'NO_SUPPORTED_ROUTE');
  assert.throws(() => selectSupportedRoutes(response([])), error => error.code === 'NO_ROUTES');
  assert.throws(() => selectSupportedRoutes({}), error => error.code === 'INVALID_RESPONSE');
});
test('경로별 25·32·38분을 차감해 13:25·13:18·13:12 순으로 추천', () => {
  const entries = recommendations(response([2280, 1500, 1920].map(seconds => syntheticItinerary({ seconds }))));
  assert.deepEqual(entries.map(route => route.providerIndex), [1, 2, 0]);
  assert.deepEqual(entries.map(route => route.estimatedDepartureDateTime.slice(11, 19)), ['13:25:00', '13:18:00', '13:12:00']);
});
test('같은 분으로 내림 표시돼도 초 단위 추정 출발시각으로 정렬', () => {
  const entries = recommendations(response([syntheticItinerary({ seconds: 727, transfers: 1 }), syntheticItinerary({ seconds: 725, transfers: 2 }), syntheticItinerary({ seconds: 729, transfers: 0 })]));
  assert.deepEqual(entries.map(route => route.providerIndex), [1, 0, 2]);
  assert.deepEqual(entries.map(route => route.estimatedDepartureDateTime.slice(11, 19)), ['13:37:55', '13:37:53', '13:37:51']);
  assert.ok(entries.every(route => route.displayDepartureDateTime.endsWith('13:37:00+09:00')));
});
test('추정 시각 동률은 환승·도보·제공자 순서로 정렬', () => {
  const entries = recommendations(response([
    syntheticItinerary({ transfers: 1, walk: 200 }), syntheticItinerary({ transfers: 0, walk: 400 }),
    syntheticItinerary({ transfers: 0, walk: 200 }), syntheticItinerary({ transfers: 0, walk: 200 }), syntheticItinerary({ transfers: 0, walk: 300 }),
  ]));
  assert.deepEqual(entries.map(route => route.providerIndex), [2, 3, 4, 1, 0]);
});
test('소요시간이 같은 서로 다른 노선은 중복으로 제거하지 않음', () => {
  const entries = recommendations(response(['봄', '여름', '가을', '겨울', '하늘'].map(label => syntheticItinerary({ label: `합성 ${label}` }))));
  assert.equal(entries.length, 5); assert.deepEqual(entries.map(route => route.providerIndex), [0, 1, 2, 3, 4]);
  assert.equal(new Set(entries.map(route => route.legs[1].route)).size, 5);
});
test('비정상적으로 6개 이상 반환되어도 원본 첫 5개만 처리', () => {
  const data = structuredClone(syntheticMultipleRoutes); data.metaData.plan.itineraries.push(syntheticItinerary({ seconds: 100 }));
  const entries = recommendations(data); assert.equal(entries.length, 5); assert.ok(entries.every(route => route.providerIndex < 5));
});
test('자정·연말·월말·윤년 경계에서 경로별 초 단위 값과 분 내림 보존', () => {
  for (const [date, previous] of [['2026-11-17', '2026-11-16'], ['2026-05-01', '2026-04-30'], ['2027-01-01', '2026-12-31'], ['2028-03-01', '2028-02-29']]) {
    const entries = recommendations(response([syntheticItinerary({ seconds: 727 }), syntheticItinerary({ seconds: 600 })]), `${date}T00:05:00+09:00`);
    assert.equal(entries[0].estimatedDepartureDateTime, `${previous}T23:55:00+09:00`);
    assert.equal(entries[1].estimatedDepartureDateTime, `${previous}T23:52:53+09:00`); assert.equal(entries[1].displayDepartureDateTime, `${previous}T23:52:00+09:00`);
  }
});
test('계산 가능한 날짜 범위를 벗어난 후보만 제외하고 나머지 유지', () => {
  const routes = selectSupportedRoutes(response([syntheticItinerary({ seconds: Number.MAX_SAFE_INTEGER }), syntheticItinerary()]));
  assert.deepEqual(createRouteRecommendations(routes, target).map(route => route.providerIndex), [1]);
});
test('프런트엔드에서 모든 경로의 시간·구간·한계 문구 검증', () => {
  assert.equal(isRecommendationResponse(dto(), target), true);
  for (const mutate of [
    data => { data.recommendations[1].estimatedDepartureDateTime = '2026-11-16T13:59:00+09:00'; },
    data => { data.recommendations[1].displayDepartureDateTime = '2026-11-16T13:26:00+09:00'; },
    data => { data.recommendations[1].totalDurationSeconds++; },
    data => { data.recommendations[1].legs[1].sectionTime = -1; },
    data => { data.recommendations[1].legs[1].route = ''; },
    data => { data.recommendations[1].modes = ['TRAIN']; },
    data => { data.recommendations[1].limitations = ['정시 도착 보장']; },
    data => { data.recommendations[1].providerIndex = data.recommendations[0].providerIndex; },
    data => { data.recommendations[1] = null; },
  ]) { const data = dto(); mutate(data); assert.equal(isRecommendationResponse(data, target), false); }
});
test('프런트엔드는 빈 배열·과다 후보·잘못된 정렬·다른 목표 시각을 거부', () => {
  for (const data of [{}, { targetArrivalDateTime: target, recommendations: [] }, { ...dto(), recommendations: [...dto().recommendations, dto().recommendations[0]] }, { ...dto(), recommendations: dto().recommendations.reverse() }]) assert.equal(isRecommendationResponse(data, target), false);
  assert.equal(isRecommendationResponse(dto(), '2026-11-16T13:40:00+09:00'), false);
});
test('providerIndex로 카드 선택을 변경하며 받은 경로 목록은 유지', () => {
  const state = { ...createJourneyState(), result: dto(), selectedProviderIndex: 4 };
  const next = selectRecommendation(state, 2); assert.equal(next.selectedProviderIndex, 2); assert.equal(next.result, state.result);
  assert.equal(selectRecommendation(next, 99), next); assert.equal(selectRecommendation({ ...next, result: null }, 2).result, null);
});
test('어떤 입력 변경도 다중 추천과 선택을 초기화하고 일정 자동 계산 유지', () => {
  const state = { ...changeJourneyInput(createJourneyState(), { desiredArrivalDate: '2026-11-16', desiredArrivalTime: '14:00' }), result: dto(), selectedProviderIndex: 2 };
  for (const patch of [{ originText: '새 출발지' }, { destinationText: '새 목적지' }, { desiredArrivalDate: '2026-11-17' }, { desiredArrivalTime: '15:00' }, { bufferMinutes: 20 }]) {
    const next = changeJourneyInput(state, patch); assert.equal(next.result, null); assert.equal(next.selectedProviderIndex, null); assert.ok(next.scheduleResult);
  }
  const selected = choosePlace(state, 'origin', { id: 'synthetic', name: '합성 새 장소', longitude: 127.1, latitude: 37.1, selectionToken: 'synthetic-token' });
  assert.equal(selected.result, null); assert.equal(selected.selectedProviderIndex, null);
});
