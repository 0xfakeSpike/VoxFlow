import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { app } from 'electron';
import { DEFAULT_CONFIG, PROVIDER_PRESETS } from '../shared/defaults';
import type { AppConfig, HistoryItem, ProviderPreset } from '../shared/types';

function loadDotEnvFromProject(): Record<string, string> {
  const candidates = [
    path.resolve(process.cwd(), '.env'),
    path.resolve(__dirname, '../../.env'),
  ];
  const envMap: Record<string, string> = {};
  for (const file of candidates) {
    try {
      if (!fs.existsSync(file)) continue;
      const lines = fs.readFileSync(file, 'utf-8').split(/\r?\n/);
      for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line || line.startsWith('#')) continue;
        const eq = line.indexOf('=');
        if (eq <= 0) continue;
        const key = line.slice(0, eq).trim();
        const val = line.slice(eq + 1).trim().replace(/^['"]|['"]$/g, '');
        if (key && !(key in envMap)) {
          envMap[key] = val;
        }
      }
    } catch {
      // Ignore unreadable .env candidates
    }
  }
  return envMap;
}

function buildEnvHydratedDefaultConfig(): AppConfig {
  const dotEnv = loadDotEnvFromProject();
  const getVar = (k: string): string => (process.env[k] ?? dotEnv[k] ?? '').trim();

  const presetRaw = getVar('VOXFLOW_PROVIDER') as ProviderPreset;
  const preset: ProviderPreset =
    presetRaw && presetRaw in PROVIDER_PRESETS ? presetRaw : DEFAULT_CONFIG.providerPreset;
  const presetInfo = PROVIDER_PRESETS[preset];

  const apiBase = getVar('VOXFLOW_API_BASE') || presetInfo.asrBaseUrl;
  const apiKey = getVar('VOXFLOW_API_KEY') || getVar('OPENROUTER_API_KEY') || getVar('OPENAI_API_KEY');
  const asrModel = getVar('VOXFLOW_ASR_MODEL') || presetInfo.asrModel;
  const llmModel = getVar('VOXFLOW_LLM_MODEL') || presetInfo.llmModel;

  return {
    ...DEFAULT_CONFIG,
    providerPreset: apiKey ? preset : 'demo',
    asrProtocol: presetInfo.asrProtocol,
    asrBaseUrl: apiBase,
    asrApiKey: apiKey,
    asrModel,
    llmBaseUrl: apiBase,
    llmApiKey: apiKey,
    llmModel,
  };
}

interface PersistedData {
  config: AppConfig;
  history: HistoryItem[];
}

const MAX_HISTORY_ITEMS = 200;

export class AppStore {
  private filePath: string;
  private data: PersistedData;

  constructor(customDir?: string) {
    const dir = customDir ?? app.getPath('userData');
    fs.mkdirSync(dir, { recursive: true });
    this.filePath = path.join(dir, 'voxflow-data.json');
    this.data = this.load();
  }

  private load(): PersistedData {
    const envDefaults = buildEnvHydratedDefaultConfig();
    try {
      if (fs.existsSync(this.filePath)) {
        const raw = fs.readFileSync(this.filePath, 'utf-8');
        const parsed = JSON.parse(raw) as Partial<PersistedData>;
        const mergedConfig: AppConfig = {
          ...envDefaults,
          ...(parsed.config ?? {}),
          appStyleRules: Array.isArray(parsed.config?.appStyleRules)
            ? parsed.config.appStyleRules
            : envDefaults.appStyleRules,
          dictionary: Array.isArray(parsed.config?.dictionary)
            ? parsed.config.dictionary
            : envDefaults.dictionary,
        };
        // If user has no saved key yet, hydrate automatically from project .env
        if (!mergedConfig.asrApiKey && envDefaults.asrApiKey) {
          mergedConfig.asrApiKey = envDefaults.asrApiKey;
          mergedConfig.llmApiKey = mergedConfig.llmApiKey || envDefaults.llmApiKey;
        }
        return {
          config: mergedConfig,
          history: Array.isArray(parsed.history) ? parsed.history.slice(0, MAX_HISTORY_ITEMS) : [],
        };
      }
    } catch (err) {
      console.error('[VoxFlow Store] Failed to read persisted data, using defaults:', err);
    }

    return {
      config: envDefaults,
      history: [],
    };
  }

  private save(): void {
    try {
      const tmp = `${this.filePath}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2), { encoding: 'utf-8', mode: 0o600 });
      fs.renameSync(tmp, this.filePath);
    } catch (err) {
      console.error('[VoxFlow Store] Failed to persist data:', err);
    }
  }

  getConfig(): AppConfig {
    return { ...this.data.config };
  }

  updateConfig(patch: Partial<AppConfig>): AppConfig {
    this.data.config = {
      ...this.data.config,
      ...patch,
    };
    this.save();
    return this.getConfig();
  }

  getHistory(): HistoryItem[] {
    return [...this.data.history];
  }

  addHistory(item: HistoryItem): HistoryItem[] {
    this.data.history = [item, ...this.data.history].slice(0, MAX_HISTORY_ITEMS);
    this.save();
    return this.getHistory();
  }

  updateHistory(id: string, patch: Partial<HistoryItem>): void {
    const index = this.data.history.findIndex((item) => item.id === id);
    if (index === -1) return;
    this.data.history[index] = { ...this.data.history[index], ...patch };
    this.save();
  }

  deleteHistory(id: string): HistoryItem[] {
    this.data.history = this.data.history.filter((item) => item.id !== id);
    this.save();
    return this.getHistory();
  }

  clearHistory(): HistoryItem[] {
    this.data.history = [];
    this.save();
    return [];
  }
}
