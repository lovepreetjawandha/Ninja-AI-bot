import type { NinjaApi } from '../preload/index';

declare global {
  interface Window {
    ninjaApi: NinjaApi;
  }
}

export {};
