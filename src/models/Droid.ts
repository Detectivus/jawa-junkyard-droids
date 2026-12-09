export type PartCategory = "head" | "body" | "legs";
export type DroidParts = Record<PartCategory, string>;
export type GameScreen = "loading" | "load-error" | "menu" | "tutorial" | "memorization" | "assembly" | "success" | "timeout" | "exit-confirm";
export type GameStatus = "idle" | "memorization" | "assembly" | "success" | "timeout";

export interface Part {
  id: string;
  name: string;
  color: string;
  accent: string;
  style: number;
}

export interface DroidConfig {
  parts: Record<PartCategory, Part[]>;
}
