import fs from 'node:fs';
import path from 'node:path';
import type { StoragePathsInfo } from '../shared/types';

export function resolveStoragePaths(appRoot: string): StoragePathsInfo {
  const envDir = process.env.NINJA_DATA_DIR?.trim();
  const dataDir =
    envDir && envDir.length > 0
      ? path.resolve(envDir)
      : path.join(appRoot, 'data');

  const paths: StoragePathsInfo = {
    dataDir,
    storeFile: path.join(dataDir, 'ninja-ai-store.json'),
    logsDir: path.join(dataDir, 'logs'),
    whisperCacheDir: path.join(dataDir, 'whisper-cache'),
    ollamaModelsDir: path.join(dataDir, 'ollama-models'),
    venvPythonPath: path.join(
      dataDir,
      'venv',
      process.platform === 'win32' ? 'Scripts' : 'bin',
      process.platform === 'win32' ? 'python.exe' : 'python',
    ),
  };

  for (const dir of [paths.dataDir, paths.logsDir, paths.whisperCacheDir, paths.ollamaModelsDir]) {
    fs.mkdirSync(dir, { recursive: true });
  }

  return paths;
}
