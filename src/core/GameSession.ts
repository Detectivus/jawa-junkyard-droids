import type { EventBus } from "./EventBus";
import type { GameState } from "./GameState";
import type { ConfigLoader } from "../services/ConfigLoader";
import type { RecordsRepository } from "../services/RecordsRepository";
import type { AssemblyValidator } from "../components/Validator/AssemblyValidator";
import type { ScoreCalculator } from "../components/Score/ScoreCalculator";
import type { AudioController } from "../components/Audio/AudioController";
import type { DroidParts, GameScreen } from "../models/Droid";

export class GameSession {
    private tickAccumulator = 0;
    private exitReturnScreen: GameScreen = "assembly";

    constructor(
        private readonly state: GameState,
        private readonly events: EventBus,
        private readonly configLoader: ConfigLoader,
        private readonly records: RecordsRepository,
        private readonly validator: AssemblyValidator,
        private readonly score: ScoreCalculator,
        private readonly audio: AudioController
    ) {}

    update(delta: number): void {
        if (this.state.screen === "success" && this.state.gameStatus === "success") {
            return;
        }
        if (this.state.notificationTime > 0) {
            this.state.notificationTime = Math.max(0, this.state.notificationTime - delta);
            if (this.state.notificationTime === 0) {
                this.state.notification = "";
                if (this.state.gameStatus === "assembly" && this.state.npcMood === "refuse") this.state.npcMood = "waiting";
            }
        }

        if (this.state.screen === "memorization" && this.state.gameStatus === "memorization") {
            this.state.memorizationTimeLeft = Math.max(0, this.state.memorizationTimeLeft - delta);
            if (this.state.memorizationTimeLeft === 0) this.beginAssembly();
            return;
        }

        if (this.state.screen !== "assembly" || this.state.gameStatus !== "assembly" || this.state.isTimerPaused) return;

        this.tickAccumulator += delta;
        while (this.tickAccumulator >= 1 && this.state.timeLeft > 0) {
            this.tickAccumulator -= 1;
            this.state.timeLeft -= 1;
            this.events.emit("timer:tick", this.state.timeLeft);
            if (this.state.timeLeft <= 0) {
                this.handleTimeout();
                break;
            }
        }
    }

    startSession(): void {
        this.state.isTutorial = false;
        this.state.difficulty = 1;
        this.state.successfulAssemblies = 0;
        this.state.sessionScore = 0;
        this.state.lastReward = 0;
        this.state.screen = "memorization";
        this.state.gameStatus = "memorization";
        this.state.npcMood = "waiting";
        this.state.isTimerPaused = true;
        this.startRound();
        this.events.emit("session:started", undefined);
    }

    private startRound(): void {
        const config = this.state.config;
        if (!config) return;
        const limits = this.partLimits();
        const available = {
            head: config.parts.head.slice(0, limits.head),
            body: config.parts.body.slice(0, limits.body),
            legs: config.parts.legs.slice(0, limits.legs)
        };
        this.state.targetDroid = {
            head: this.randomId(available.head.map((p) => p.id)),
            body: this.randomId(available.body.map((p) => p.id)),
            legs: this.randomId(available.legs.map((p) => p.id))
        };
        this.state.initialParts = {
            head: available.head[0]?.id ?? "",
            body: available.body[0]?.id ?? "",
            legs: available.legs[0]?.id ?? ""
        };
        this.state.selectedParts = { ...this.state.initialParts };
        this.state.timeLeft = this.state.initialTime;
        this.state.successTimeLeft = 5;
        this.state.memorizationTimeLeft = this.state.memorizationDuration;
        this.state.correctPartsCount = 0;
        this.state.isBuildCorrect = false;
        this.state.npcMood = "waiting";
        this.state.isTimerPaused = true;
        this.state.screen = "memorization";
        this.state.gameStatus = "memorization";
        this.tickAccumulator = 0;
        // Короткая реплика запускается параллельно трёхсекундному показу голограммы.
        this.audio.playIntro();
    }

    private beginAssembly(): void {
        this.state.screen = "assembly";
        this.state.gameStatus = "assembly";
        this.state.isTimerPaused = false;
        this.state.timeLeft = this.state.initialTime;
        this.tickAccumulator = 0;
    }

    changePart(category: keyof DroidParts, direction: -1 | 1): void {
        if (this.state.gameStatus !== "assembly" || this.state.isTimerPaused || !this.state.config) return;
        const fullList = this.state.config.parts[category];
        const limit = this.partLimits()[category];
        const list = fullList.slice(0, limit);
        if (!list.length) return;
        const currentIndex = Math.max(0, list.findIndex((part) => part.id === this.state.selectedParts[category]));
        const nextIndex = (currentIndex + direction + list.length) % list.length;
        this.state.selectedParts[category] = list[nextIndex].id;
        this.state.activeCategory = category;
    }

    submitAssembly(): void {
        if (this.state.gameStatus !== "assembly" || this.state.isTimerPaused || !this.state.targetDroid) return;
        this.state.isTimerPaused = true;
        const result = this.validator.validate(this.state.selectedParts, this.state.targetDroid);
        this.state.correctPartsCount = result.correctPartsCount;
        this.state.isBuildCorrect = result.correct;

        if (result.correct) {
            // Сначала рассчитываем и начисляем награду.
            this.state.lastReward = this.state.isTutorial
                ? 0
                : this.score.calculate(this.state.timeLeft);

            this.state.sessionScore += this.state.lastReward;

            this.events.emit("score:changed", this.state.sessionScore);

            // Обновляем прогрессию сложности.
            if (!this.state.isTutorial) {
                this.state.successfulAssemblies++;

                if (this.state.successfulAssemblies >= 3 && this.state.difficulty < 3) {
                    this.state.difficulty++;
                    this.state.successfulAssemblies = 0;
                }
            }

            // Только после расчёта очков показываем окно победы.
            this.state.npcMood = "happy";
            this.state.gameStatus = "success";
            this.state.screen = "success";
            this.state.successTimeLeft = 0;

            this.events.emit("assembly:completed", {
                correct: true,
                reward: this.state.lastReward
            });

            this.audio.playSuccess();
        } else {
            this.state.npcMood = "refuse";
            this.state.isTimerPaused = false;
            this.state.notification = "НЕВЕРНАЯ СБОРКА! ПОПРОБУЙ ЕЩЁ РАЗ";
            this.state.notificationTime = 2.2;
            this.events.emit("assembly:completed", { correct: false, reward: 0 });
            this.audio.playFailure();
        }
    }

    continueAfterSuccess(): void {
        if (this.state.gameStatus !== "success") return;
        if (this.state.isTutorial) {
            this.state.isTutorial = false;
            this.state.screen = "menu";
            this.state.gameStatus = "idle";
            this.state.isTimerPaused = false;
            return;
        }
        this.startRound();
    }

    startTutorial(): void {
        this.state.isTutorial = true;
        this.state.tutorialPage = 0;
        this.state.screen = "tutorial";
        this.state.gameStatus = "idle";
        this.state.isTimerPaused = true;
    }

    setTutorialPage(page: number): void {
        this.state.tutorialPage = Math.max(0, Math.min(3, page));
    }

    startTutorialRound(): void {
        if (!this.state.config) return;
        this.state.difficulty = 1;
        this.state.isTutorial = true;
        this.startRound();
    }

    private partLimits(): Record<keyof DroidParts, number> {
        if (this.state.difficulty === 1) return { head: 3, body: 3, legs: 3 };
        if (this.state.difficulty === 2) return { head: 6, body: 6, legs: 5 };
        return { head: 10, body: 6, legs: 5 };
    }

    restartAfterTimeout(): void {
        if (this.state.gameStatus !== "timeout") return;
        this.state.sessionScore = 0;
        this.state.lastReward = 0;
        this.startRound();
    }

    requestExit(): void {
        if (this.state.screen !== "assembly" && this.state.screen !== "memorization") return;
        this.exitReturnScreen = this.state.screen;
        this.state.isTimerPaused = true;
        this.state.screen = "exit-confirm";
    }

    cancelExit(): void {
        if (this.state.screen !== "exit-confirm") return;
        this.state.screen = this.exitReturnScreen;
        this.state.isTimerPaused = this.exitReturnScreen !== "assembly";
    }

    finishSession(): void {
        const saved = this.records.load();
        saved.totalScore += this.state.sessionScore;
        saved.maxSessionScore = Math.max(saved.maxSessionScore, this.state.sessionScore);
        saved.soundEnabled = this.state.soundEnabled;
        this.records.save(saved);
        this.state.records = saved;
        this.state.screen = "menu";
        this.state.gameStatus = "idle";
        this.state.isTimerPaused = false;
        this.state.targetDroid = null;
        this.state.npcMood = "waiting";
        this.events.emit("session:finished", {
            totalScore: saved.totalScore,
            maxSessionScore: saved.maxSessionScore
        });
    }

    toggleSound(): void {
        this.state.soundEnabled = !this.state.soundEnabled;
        this.audio.setEnabled(this.state.soundEnabled);
        const saved = this.records.load();
        saved.soundEnabled = this.state.soundEnabled;
        this.records.save(saved);
        this.state.records = saved;
        this.events.emit("sound:changed", this.state.soundEnabled);
    }

    retryLoading(): void {
        this.state.loadingError = false;
        this.state.loadingProgress = 0;
        this.state.screen = "loading";
        void this.configLoader.load((progress) => {
            this.state.loadingProgress = progress;
        }).then((config) => {
            this.state.config = config;
            this.state.records = this.records.load();
            this.state.soundEnabled = this.state.records.soundEnabled;
            this.audio.setEnabled(this.state.soundEnabled);
            this.state.screen = "menu";
        }).catch(() => {
            this.state.loadingError = true;
            this.state.screen = "load-error";
        });
    }

    setScreen(screen: GameScreen): void {
        this.state.screen = screen;
    }

    private handleTimeout(): void {
        this.state.timeLeft = 0;
        this.state.gameStatus = "timeout";
        this.state.screen = "timeout";
        this.state.isTimerPaused = true;
        this.state.npcMood = "angry";
        this.events.emit("time:expired", undefined);
        this.audio.playTimeout();
    }

    private randomId(ids: string[]): string {
        return ids[Math.floor(Math.random() * ids.length)] ?? "";
    }
}
