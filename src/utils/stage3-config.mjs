import { ServiceError } from '../api/service-error.mjs';

export function stage3Config(env = {}) {
  return {
    poi: { enabled: env.ENABLE_LIVE_POI === 'true', apiKey: env.TMAP_POI_APP_KEY || env.TMAP_APP_KEY },
    transit: { enabled: env.ENABLE_LIVE_TRANSIT === 'true', apiKey: env.TMAP_APP_KEY },
  };
}

export function assertLiveAllowed(config, service) {
  if (!config.enabled) throw new ServiceError('LIVE_DISABLED', 503, `${service === 'poi' ? '장소' : '경로'} 조회가 아직 활성화되지 않았어요. 서버 설정을 확인해 주세요.`);
  if (typeof config.apiKey !== 'string' || !config.apiKey.trim() || /\s/.test(config.apiKey) || config.apiKey.toLowerCase() === 'undefined') throw new ServiceError('MISSING_KEY', 503, `${service === 'poi' ? '장소 검색' : '경로 조회'} 키 설정을 확인해 주세요.`);
}
