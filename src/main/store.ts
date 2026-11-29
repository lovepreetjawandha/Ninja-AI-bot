import fs from 'node:fs';
import path from 'node:path';
import { createDefaultStore, hydrateStore } from '../shared/storage';
import type { PersistedStore } from '../shared/types';
import type { DiagnosticLogger } from './logger';

export class LocalStoreManager {
  private filePath: string;
  private logger?: DiagnosticLogger;
  private state: PersistedStore;
  private listeners = new Set<(store: PersistedStore) => void>();

  constructor(filePath: string, logger?: DiagnosticLogger) {
    this.filePath = filePath;
    this.logger = logger;
    this.state = this.load();
  }

  private load(): PersistedStore {
    try {
      if (fs.existsSync(this.filePath)) {
        const raw = fs.readFileSync(this.filePath, 'utf-8');
        return hydrateStore(JSON.parse(raw), process.env);
      }
    } catch (err) {
      this.logger?.error(
        'LocalStoreManager',
        `Failed to parse store at ${this.filePath}; initializing defaults: ${String(err)}`,
      );
    }
    return hydrateStore(createDefaultStore(), process.env);
  }

  private persist(): void {
    try {
      const dir = path.dirname(this.filePath);
      fs.mkdirSync(dir, { recursive: true });
      const tmp = `${this.filePath}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(this.state, null, 2), 'utf-8');
      fs.renameSync(tmp, this.filePath);
    } catch (err) {
      this.logger?.error('LocalStoreManager', `Failed to persist store: ${String(err)}`);
    }
  }

  getState(): PersistedStore {
    return this.state;
  }

  setState(next: PersistedStore): PersistedStore {
    this.state = next;
    this.persist();
    for (const listener of this.listeners) {
      listener(this.state);
    }
    return this.state;
  }

  update(updater: (current: PersistedStore) => PersistedStore): PersistedStore {
    return this.setState(updater(this.state));
  }

  subscribe(listener: (store: PersistedStore) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
}
