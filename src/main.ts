import "./styles/main.css";
import { EventBus } from "./core/EventBus";
import { GameState } from "./core/GameState";
import { GameSession } from "./core/GameSession";
import { GameLoop } from "./core/GameLoop";
import { CanvasRenderer } from "./components/Renderer/CanvasRenderer";
import { ScreenManager } from "./components/UI/ScreenManager";
import { HUD } from "./components/UI/HUD";
import { AssemblyValidator } from "./components/Validator/AssemblyValidator";
import { ScoreCalculator } from "./components/Score/ScoreCalculator";
import { AudioController } from "./components/Audio/AudioController";
import { ConfigLoader } from "./services/ConfigLoader";
import { RecordsRepository } from "./services/RecordsRepository";

async function start(): Promise<void> {
    const canvas = document.querySelector<HTMLCanvasElement>("#game-canvas");
    if (!canvas) throw new Error("Не найден игровой canvas.");

    const eventBus = new EventBus();
    const state = new GameState();
    const records = new RecordsRepository();
    const audio = new AudioController();
    // Предварительно декодируем музыку во время загрузки ресурсов.
    // Реальное воспроизведение начнётся после первого действия пользователя.
    audio.prepare();
    const validator = new AssemblyValidator();
    const scoreCalculator = new ScoreCalculator();
    const renderer = new CanvasRenderer(canvas);
    const screens = new ScreenManager();
    const hud = new HUD(canvas, renderer, state, eventBus, audio);
    const configLoader = new ConfigLoader();

    const session = new GameSession(
        state, eventBus, configLoader, records, validator, scoreCalculator, audio
    );

    hud.attach();

    // Браузеры запрещают autoplay до первого действия пользователя.
    // Первый клик/тап/нажатие клавиши активирует Web Audio и фоновую музыку.
    const unlockAudio = () => { void audio.unlock(); };
    window.addEventListener("pointerdown", unlockAudio, { once: true });
    window.addEventListener("keydown", unlockAudio, { once: true });
    // Единая процедура первичной и повторной загрузки всех игровых ресурсов.
    // Она используется как при старте приложения, так и по кнопке «Повторить».
    const loadGameResources = async (): Promise<void> => {
        state.loadingError = false;
        state.loadingProgress = 0;
        state.screen = "loading";
        screens.show("loading");
        renderer.render(state);

        try {
            await renderer.loadAssets((progress) => {
                state.loadingProgress = progress * 0.75;
                renderer.render(state);
            });

            const config = await configLoader.load((progress) => {
                state.loadingProgress = 0.75 + progress * 0.25;
                renderer.render(state);
            });

            state.config = config;
            state.records = records.load();
            state.soundEnabled = state.records.soundEnabled;
            state.loadingProgress = 1;
            state.loadingError = false;
            state.screen = "menu";
            screens.show("menu");
            audio.setEnabled(state.soundEnabled);
            renderer.render(state);
        } catch (error) {
            console.error("Ошибка загрузки игровых ресурсов:", error);
            state.loadingError = true;
            state.screen = "load-error";
            screens.show("load-error");
            renderer.render(state);
        }
    };

    // Обработчик регистрируется до первой загрузки, чтобы повторный запуск
    // всегда проходил через ту же процедуру, что и первоначальная загрузка.
    window.addEventListener("jawa:retry-load", () => {
        void loadGameResources();
    });

    await loadGameResources();

    eventBus.on("game:render", () => renderer.render(state));
    const loop = new GameLoop(session, eventBus);
    loop.start();

    // Connect the visual HUD actions to the application/session layer.
    const refresh = () => {
        screens.show(state.screen);
        renderer.render(state);
    };
    window.addEventListener("jawa:start-session", () => session.startSession());
    window.addEventListener("jawa:tutorial", () => session.startTutorial());
    window.addEventListener("jawa:tutorial-next", () => session.setTutorialPage(state.tutorialPage + 1));
    window.addEventListener("jawa:tutorial-start", () => session.startTutorialRound());
    window.addEventListener("jawa:tutorial-menu", () => { state.isTutorial = false; state.screen = "menu"; state.gameStatus = "idle"; state.isTimerPaused = false; });
    window.addEventListener("jawa:submit", () => session.submitAssembly());
    window.addEventListener("jawa:continue", () => session.continueAfterSuccess());
    window.addEventListener("jawa:restart", () => session.restartAfterTimeout());
    window.addEventListener("jawa:finish-session", () => session.finishSession());
    window.addEventListener("jawa:cancel-exit", () => session.cancelExit());
    window.addEventListener("jawa:toggle-sound", () => {
        // HUD toggles the state immediately; persist the resulting value here.
        const current = records.load();
        current.soundEnabled = state.soundEnabled;
        records.save(current);
        state.records = current;
    });
    window.addEventListener("jawa:change-part", (event) => {
        const detail = (event as CustomEvent<{ category: "head" | "body" | "legs"; direction: -1 | 1 }>).detail;
        session.changePart(detail.category, detail.direction);
    });
    window.addEventListener("jawa:exit", () => session.requestExit());
    eventBus.on("game:render", refresh);
    window.addEventListener("resize", () => renderer.resize());
}

void start();
