export { Buffer } from 'buffer/';
export const process = { env: {}, browser: true, version: '', nextTick: (f: (...a: unknown[]) => void, ...a: unknown[]) => queueMicrotask(() => f(...a)) };
