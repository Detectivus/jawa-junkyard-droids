import type { DroidConfig } from "../models/Droid";

export class ConfigLoader {
  async load(onProgress: (progress: number) => void): Promise<DroidConfig> {
    onProgress(0.15);
    const response = await fetch("/data/parts.json");
    if (!response.ok) throw new Error("Не удалось загрузить конфигурацию деталей.");
    onProgress(0.65);
    const config = await response.json() as DroidConfig;
    this.validate(config);
    onProgress(1);
    return config;
  }

  private validate(config: DroidConfig): void {
    const categories = ["head", "body", "legs"] as const;
    for (const category of categories) {
      if (!Array.isArray(config.parts?.[category]) || config.parts[category].length < 2) {
        throw new Error(`В конфигурации отсутствуют детали категории ${category}.`);
      }
    }
  }
}
