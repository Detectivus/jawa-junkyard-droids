import type { DroidConfig, DroidParts, GameScreen, GameStatus, Part } from "../models/Droid";
import type { ScoreRecord } from "../models/ScoreRecord";

export class GameState {
    screen: GameScreen = "loading";
    gameStatus: GameStatus = "idle";
    config: DroidConfig | null = null;
    records: ScoreRecord = { totalScore: 0, maxSessionScore: 0, soundEnabled: true };
    soundEnabled = true;
    loadingProgress = 0;
    loadingError = false;

    targetDroid: DroidParts | null = null;
    selectedParts: DroidParts = { head: "", body: "", legs: "" };
    initialParts: DroidParts = { head: "", body: "", legs: "" };
    timeLeft = 60;
    initialTime = 60;
    memorizationDuration = 3;
    memorizationTimeLeft = 3;
    sessionScore = 0;
    lastReward = 0;
    correctPartsCount = 0;
    difficulty = 1;
    successfulAssemblies = 0;
    successTimeLeft = 5;
    tutorialPage = 0;
    isTutorial = false;
    requiredPartsCount = 3;
    isBuildCorrect = false;
    isTimerPaused = false;
    npcMood: "waiting" | "happy" | "angry" | "refuse" = "waiting";
    activeCategory: keyof DroidParts = "head";
    notification = "";
    notificationTime = 0;

    getPart(category: keyof DroidParts, id: string): Part | undefined {
        return this.config?.parts[category].find((part) => part.id === id);
    }
}
