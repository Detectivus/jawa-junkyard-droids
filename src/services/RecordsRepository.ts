import type { ScoreRecord } from "../models/ScoreRecord";

const STORAGE_KEY = "jawa-junkyard-droids-records";

const DEFAULT_RECORD: ScoreRecord = {
  totalScore: 0,
  maxSessionScore: 0,
  soundEnabled: true
};

export class RecordsRepository {
  load(): ScoreRecord {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return { ...DEFAULT_RECORD };
      const parsed = JSON.parse(raw) as Partial<ScoreRecord>;
      return {
        totalScore: Number.isFinite(parsed.totalScore) ? Number(parsed.totalScore) : 0,
        maxSessionScore: Number.isFinite(parsed.maxSessionScore) ? Number(parsed.maxSessionScore) : 0,
        soundEnabled: typeof parsed.soundEnabled === "boolean" ? parsed.soundEnabled : true
      };
    } catch {
      return { ...DEFAULT_RECORD };
    }
  }

  save(record: ScoreRecord): void {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(record));
  }
}
