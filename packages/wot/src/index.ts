// Main WoT class
export { WoT } from './wot';

// Types
export type {
  WoTOptions,
  WoTFallbackOptions,
  WoTLocalSource,
  QueryOptions,
  DistanceResult,
  TrustLookup,
  DistanceBatchOptions,
  BatchResult,
} from './types';

// Errors
export {
  WoTError,
  NetworkError,
  NotFoundError,
  TimeoutError,
  ValidationError,
} from './errors';

// Utilities (exported for advanced usage)
export {
  isValidPubkey,
  isValidOracleUrl,
  normalizePubkey,
  DEFAULT_ORACLE,
  DEFAULT_MAX_HOPS,
  DEFAULT_TIMEOUT,
  MAX_BATCH_SIZE,
  ORACLE_MIN_HOPS,
  ORACLE_MAX_HOPS,
  ORACLE_MAX_BATCH_TARGETS,
  clampMaxHops,
} from './utils';
