import type { GameState } from "../../core/GameState";
import type { DroidParts, PartCategory } from "../../models/Droid";
import { GifAnimation, type GifCrop } from "./GifAnimation";

const W = 2049;
const H = 1153;
type HitArea = { id: string; x: number; y: number; w: number; h: number };

const ASSETS: Record<string, string> = {
    menuBg: "/assets/backgrounds/menu-background.png",
    gameBg: "/assets/backgrounds/game-background.png",
    menuSign: "/assets/ui/buttons/menu-sign.png",
    menuSpring: "/assets/ui/buttons/menu-spring.png",
    menuBase: "/assets/ui/buttons/menu-base.png",
    metalButton: "/assets/ui/buttons/metal-button.png",
    assembleButton: "/assets/ui/buttons/assemble-button.png",
    rack: "/assets/ui/panels/parts-selection-rack.png",
    blueprint: "/assets/ui/panels/target-blueprint-board.png",
    dialog: "/assets/ui/panels/dialog-bubble.png",
    scoreIcon: "/assets/ui/icons/score-droid.png",
    soundOn: "/assets/ui/audio/sound-on.png",
    soundOff: "/assets/ui/audio/sound-off.png",
    headArrows: "/assets/ui/arrows/head-selector-arrows.png",
    bodyArrows: "/assets/ui/arrows/body-selector-arrows.png",
    legsArrows: "/assets/ui/arrows/legs-selector-arrows.png",
    successModal: "/assets/reference/screens/success-screen-reference.png",
    exitModal: "/assets/reference/screens/exit-screen-reference.png"
};

const GIF_ASSETS: Record<string, string> = {
    npcWait: "/assets/animations/character/waiting.gif",
    npcSuccess: "/assets/animations/character/thumbs-up.gif",
    npcReject: "/assets/animations/character/thumbs-down.gif",
    npcTimeout: "/assets/animations/character/hit-head.gif",
    animatedTimer: "/assets/animations/interface/timer.gif",
    lights: "/assets/animations/interface/lights.gif",
    arrow: "/assets/animations/interface/arrow.gif",
    boardAnimation: "/assets/animations/environment/board.gif"
};

// Прозрачные поля и размеры исходных GIF. Crop — объединённая область
// непрозрачных пикселей по всем кадрам; canvasWidth/canvasHeight — исходный холст GIF.
const NPC_GIF_LAYOUT: Record<string, {
    crop: GifCrop;
    canvasHeight: number;
}> = {
    npcWait: {
        crop: { x: 5, y: 11, width: 238, height: 404 },
        canvasHeight: 434
    },
    npcSuccess: {
        crop: { x: 13, y: 20, width: 340, height: 432 },
        canvasHeight: 471
    },
    npcReject: {
        crop: { x: 8, y: 8, width: 301, height: 407 },
        canvasHeight: 434
    },
    npcTimeout: {
        crop: { x: 10, y: 21, width: 335, height: 425 },
        canvasHeight: 465
    }
};

// Все NPC GIF масштабируются по высоте ИСХОДНОГО холста,
// а не по высоте обрезанного силуэта. Это сохраняет авторский масштаб рисунка.
// Нижняя точка исходного холста совмещается с одной базовой линией.
const NPC_DISPLAY = {
    centerX: 274,
    bottomY: 934,
    referenceCanvasHeight: 434
};

export class CanvasRenderer {
    private readonly ctx: CanvasRenderingContext2D;
    private scale = 1;
    private offsetX = 0;
    private offsetY = 0;
    private hitAreas: HitArea[] = [];
    private images = new Map<string, HTMLImageElement>();
    private gifs = new Map<string, GifAnimation>();
    private imageErrors: string[] = [];
    private activeNpcAnimation = "";
    private npcAnimationStartedAt = 0;

    constructor(private readonly canvas: HTMLCanvasElement) {
        const context = canvas.getContext("2d");
        if (!context) throw new Error("Canvas 2D недоступен.");
        this.ctx = context;
        this.resize();
    }
    private imageContain(
        key: string,
        x: number,
        y: number,
        w: number,
        h: number,
        alpha = 1
    ): void {
        const img = this.images.get(key);
        if (!img) return;

        const imageRatio = img.width / img.height;
        const boxRatio = w / h;

        let drawWidth: number;
        let drawHeight: number;

        if (imageRatio > boxRatio) {
            drawWidth = w;
            drawHeight = w / imageRatio;
        } else {
            drawHeight = h;
            drawWidth = h * imageRatio;
        }

        const drawX = x + (w - drawWidth) / 2;
        const drawY = y + (h - drawHeight) / 2;

        this.ctx.save();
        this.ctx.globalAlpha = alpha;
        this.ctx.drawImage(img, drawX, drawY, drawWidth, drawHeight);
        this.ctx.restore();
    }
    async loadAssets(onProgress: (progress: number) => void): Promise<void> {
        const entries: Array<[string, string]> = Object.entries(ASSETS);
        const gifEntries: Array<[string, string]> = Object.entries(GIF_ASSETS);
        for (const category of ["head", "body", "legs"] as const) {
            const count = category === "head" ? 10 : category === "body" ? 6 : 5;
            for (let i = 1; i <= count; i++) {
                const id = `${category}-${String(i).padStart(2, "0")}`;
                const folder = category === "head" ? "heads" : category === "body" ? "bodies" : "legs";
                entries.push([id, `/assets/parts/${folder}/${id}.png`]);
            }
        }
        // A retry starts from a clean resource state, not from a partially loaded cache.
        this.images.clear();
        for (const gif of this.gifs.values()) gif.close();
        this.gifs.clear();
        this.imageErrors = [];

        let loaded = 0;
        const totalResources = entries.length + gifEntries.length;
        const reportProgress = () => onProgress(loaded / totalResources);
        const imageResults = entries.map(([key, src]) => new Promise<void>((resolve, reject) => {
            const image = new Image();
            image.onload = () => {
                this.images.set(key, image);
                loaded++;
                reportProgress();
                resolve();
            };
            image.onerror = () => {
                this.imageErrors.push(src);
                loaded++;
                reportProgress();
                reject(new Error(`Не удалось загрузить графический ресурс: ${src}`));
            };
            image.src = src;
        }));
        const gifResults = gifEntries.map(async ([key, src]) => {
            try {
                const animation = await GifAnimation.load(src);
                this.gifs.set(key, animation);
            } catch (error) {
                this.imageErrors.push(src);
                console.error(`Не удалось декодировать GIF: ${src}`, error);
                throw error;
            } finally {
                loaded++;
                reportProgress();
            }
        });
        const results = await Promise.allSettled([...imageResults, ...gifResults]);

        if (this.imageErrors.length > 0) {
            throw new Error(`Не удалось загрузить ${this.imageErrors.length} графических ресурсов: ${this.imageErrors.join(", ")}`);
        }

        // Защита на случай неожиданного отклонения одной из задач загрузки.
        const rejected = results.find((result) => result.status === "rejected");
        if (rejected?.status === "rejected") throw rejected.reason;
    }

    resize(): void {
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const bounds = this.canvas.parentElement?.getBoundingClientRect() ?? { width: W, height: H };
        this.canvas.width = Math.max(1, Math.floor(bounds.width * dpr));
        this.canvas.height = Math.max(1, Math.floor(bounds.height * dpr));
        this.scale = Math.min(this.canvas.width / W, this.canvas.height / H);
        this.offsetX = (this.canvas.width - W * this.scale) / 2;
        this.offsetY = (this.canvas.height - H * this.scale) / 2;
        this.ctx.setTransform(this.scale, 0, 0, this.scale, this.offsetX, this.offsetY);
    }

    toLogicalPoint(event: PointerEvent): { x: number; y: number } {
        const rect = this.canvas.getBoundingClientRect();
        const px = (event.clientX - rect.left) * (this.canvas.width / rect.width);
        const py = (event.clientY - rect.top) * (this.canvas.height / rect.height);
        return { x: (px - this.offsetX) / this.scale, y: (py - this.offsetY) / this.scale };
    }

    render(state: GameState): void {
        this.ctx.setTransform(this.scale, 0, 0, this.scale, this.offsetX, this.offsetY);
        this.hitAreas = [];
        this.ctx.clearRect(0, 0, W, H);
        if (state.screen === "loading") this.drawLoading(state);
        else if (state.screen === "load-error") this.drawLoadError();
        else if (state.screen === "menu") this.drawMenu(state);
        else if (state.screen === "tutorial") this.drawTutorial(state);
        else {
            this.drawGame(state, state.screen === "memorization");
            if (state.screen === "success") this.drawSuccess(state);
            if (state.screen === "timeout") this.drawTimeout(state);
            if (state.screen === "exit-confirm") this.drawExitConfirm(state);
        }
    }

    getHitAreas(): ReadonlyArray<HitArea> { return this.hitAreas; }

    private image(key: string, x: number, y: number, w: number, h: number, alpha = 1): void {
        const img = this.images.get(key);
        if (!img) return;
        this.ctx.save();
        this.ctx.globalAlpha = alpha;
        this.ctx.drawImage(img, x, y, w, h);
        this.ctx.restore();
    }


    private background(key: string): void {
        const img = this.images.get(key);
        if (!img) { this.ctx.fillStyle = "#33261b"; this.ctx.fillRect(0, 0, W, H); return; }
        // Figma backgrounds are composed as full-bleed scenes; preserve the entire painted scene.
        this.ctx.drawImage(img, 0, 0, W, H);
    }

    private addHit(id: string, x: number, y: number, w: number, h: number): void {
        this.hitAreas.push({ id, x, y, w, h });
    }

    private text(value: string, x: number, y: number, size: number, color = "#fff", align: CanvasTextAlign = "center", weight = 700): void {
        const c = this.ctx;
        c.save();
        c.font = `${weight} ${size}px "Trebuchet MS", Arial, sans-serif`;
        c.textAlign = align;
        c.textBaseline = "middle";
        c.fillStyle = color;
        c.shadowColor = "rgba(0,0,0,.65)";
        c.shadowBlur = 3;
        c.fillText(value, x, y, 1500);
        c.restore();
    }

    private drawLoading(state: GameState): void {
        this.ctx.fillStyle = "#211912";
        this.ctx.fillRect(0, 0, W, H);
        this.image("menuBg", 0, 0, W, H);
        this.ctx.fillStyle = "rgba(25,17,11,.55)";
        this.ctx.fillRect(0, 0, W, H);
        this.text("JAWA JUNKYARD DROIDS", W / 2, 485, 62, "#f6d38b");
        this.text("ЗАГРУЗКА РЕСУРСОВ", W / 2, 565, 28, "#fff1d8");
        this.ctx.fillStyle = "rgba(40,25,13,.8)";
        this.ctx.fillRect(550, 630, 788, 34);
        this.ctx.fillStyle = "#f59b32";
        this.ctx.fillRect(555, 635, 778 * state.loadingProgress, 24);
        this.text(`${Math.round(state.loadingProgress * 100)}%`, W / 2, 700, 24);
    }

    private drawLoadError(): void {
        this.ctx.fillStyle = "#241910"; this.ctx.fillRect(0, 0, W, H);
        this.image("menuBg", 0, 0, W, H);
        this.ctx.fillStyle = "rgba(0,0,0,.62)"; this.ctx.fillRect(0, 0, W, H);
        this.text("ОШИБКА ЗАГРУЗКИ", W / 2, 470, 48, "#fff0d4");
        this.text("Ошибка соединения. Проверьте подключение к сети", W / 2, 550, 27, "#fff1d8");
        this.image("metalButton", 700, 610, 488, 125);
        this.text("Повторить", 944, 675, 32, "#fff", "center");
        this.addHit("retry-load", 700, 610, 488, 125);
    }

    private drawMenu(state: GameState): void {
        this.background("menuBg");
        // Align all three mechanical pieces to the center of the sign.
        // The spring sits behind both the support and the sign, so their edges overlap
        // and the assembly reads as one connected object rather than three stickers.
        const standCenterX = 935;
        this.image("menuSpring", standCenterX - 65, 525, 130, 185);
        this.image("menuBase", standCenterX - 135, 675, 270, 420);
        this.image("menuSign", 680, 455, 710, 183);
        this.text("Начать игру", standCenterX+100, 544, 49, "#f4c51c", "center", 800);
        this.addHit("start", 570, 455, 710, 180);
        this.image("metalButton", 790, 665, 490, 115);
        this.text("Обучение", 1035, 722, 37, "#fff", "center", 700);
        this.addHit("tutorial", 790, 665, 490, 115);
        this.image(state.soundEnabled ? "soundOn" : "soundOff", 1901, 35, 92, 88);
        this.addHit("sound", 1886, 20, 130, 115);
        this.text(`Общий счёт: ${state.records.totalScore}`, 78, 1040, 37, "#fff", "left", 600);
        this.text(`Максимум очков: ${state.records.maxSessionScore}`, 78, 1110, 37, "#fff", "left", 600);
    }

    private drawTutorial(state: GameState): void {
        this.background("menuBg");
        this.ctx.fillStyle = "rgba(18,12,7,.78)";
        this.ctx.fillRect(0, 0, W, H);
        const titles = ["ОБУЧЕНИЕ", "ШАГ 1 — ЗАПОМНИ", "ШАГ 2 — СОБЕРИ", "ГОТОВО К ИГРЕ"];
        const paragraphs = [
            ["Добро пожаловать на свалку дроидов!", "В этом коротком обучении разберём основные правила."],
            ["Перед сборкой появится голограмма дроида.", "Запомни его голову, корпус и ноги — показ длится 3 секунды."],
            ["Во время сборки переключай детали стрелками на панели справа.", "Клавиатура тоже работает: вверх/вниз — голова/ноги, влево/вправо — корпус.", "Когда дроид совпадёт с образцом, нажми «Собрать»."],
            ["За правильную сборку начисляются очки.", "Каждые 3 успешные сборки сложность повышается.", "Готов? Переходи к тренировочному раунду!"]
        ];
        this.text(titles[state.tutorialPage] ?? "ОБУЧЕНИЕ", W / 2, 300, 54, "#f6d38b");
        paragraphs[state.tutorialPage]?.forEach((line, index) => this.text(line, W / 2, 440 + index * 68, 30, "#fff", "center", 600));
        this.image("metalButton", 600, 830, 420, 125);
        this.image("metalButton", 1028, 830, 420, 125);

// Слева — возврат в меню, справа — продолжение обучения.
        this.text("В меню", 810, 895, 38, "#fff");
        this.text(state.tutorialPage === 3 ? "Начать" : "Далее", 1238, 895, 38, "#fff");

        this.addHit("tutorial-menu", 600, 830, 420, 125);
        this.addHit(state.tutorialPage === 3 ? "tutorial-start" : "tutorial-next", 1028, 830, 420, 125);
    }

    private drawGame(state: GameState, hologram: boolean): void {
        this.background("gameBg");

        // Score HUD.
        this.image("scoreIcon", 35, 14, 100, 120);
        this.ctx.fillStyle = "rgba(25,15,8,.72)";
        this.ctx.fillRect(35, 145, 355, 70);
        this.text(`СЛОЖНОСТЬ: ${state.difficulty}/3`, 55, 180, 29, "#f6d38b", "left", 700);
        this.text(String(state.sessionScore), 153, 77, 48, "#fff", "left", 500);
        this.image(state.soundEnabled ? "soundOn" : "soundOff", 1451, 24, 92, 88);
        this.addHit("sound", 1436, 15, 120, 105);

        // Industrial rack on the right side of the scene.
        this.image("rack", 1485, 0, 564, 1135);
        this.drawGif("animatedTimer", 1711, 94, 329, 23, "loop");
        this.drawGif("lights", 1946, 42, 63, 12, "loop");
        this.text(this.formatTime(hologram ? state.initialTime : state.timeLeft), 1611, 85, 53, "#fff", "left", 700);

        // The three category selectors are the original orange plates with their arrows.
        this.drawSelector("headArrows", "head", 1676, 205);
        this.drawSelector("bodyArrows", "body", 1676, 410);
        this.drawSelector("legsArrows", "legs", 1676, 615);
        this.drawSelectorGifArrows(1676, 205);
        this.drawSelectorGifArrows(1676, 410);
        this.drawSelectorGifArrows(1676, 615);

        // Деревянная рамка окружения располагается за NPC, сам персонаж — поверх неё.
        this.drawGif("boardAnimation", 80, 455, 300, 490, "loop");
        const npcKey = state.npcMood === "happy" ? "npcSuccess" : state.npcMood === "angry" ? "npcTimeout" : state.npcMood === "refuse" ? "npcReject" : "npcWait";
        const npcMode = npcKey === "npcWait" || npcKey === "npcTimeout" ? "loop" : "hold";
        if (this.activeNpcAnimation !== npcKey) {
            this.activeNpcAnimation = npcKey;
            this.npcAnimationStartedAt = performance.now();
        }

        const npcLayout = NPC_GIF_LAYOUT[npcKey];
        const npcScale = NPC_DISPLAY.referenceCanvasHeight / npcLayout.canvasHeight;

        // Сохраняем координаты персонажа относительно исходного холста GIF:
        // масштабируем crop вместе с прозрачными полями, затем рисуем только силуэт.
        const npcWidth = npcLayout.crop.width * npcScale;
        const npcHeight = npcLayout.crop.height * npcScale;
        const npcX = NPC_DISPLAY.centerX - npcWidth / 2;
        const npcY =
            NPC_DISPLAY.bottomY -
            (npcLayout.crop.y + npcLayout.crop.height) * npcScale;

        this.drawGif(
            npcKey,
            npcX,
            npcY,
            npcWidth,
            npcHeight,
            npcMode,
            this.npcAnimationStartedAt,
            npcLayout.crop
        );

        if (hologram && state.targetDroid) {
            this.image("blueprint", 35, 245, 667, 845);
            this.drawDroid(state.targetDroid, 365, 865, 0.52);
            this.text("ЗАПОМНИ ДРОИДА", 365, 305, 24, "#4c5559", "center", 700);
            this.text(`${Math.ceil(state.memorizationTimeLeft)} сек.`, 365, 1010, 25, "#4c5559");
            this.addHit("exit", 0, 1005, 570, 148);
            this.image("metalButton", 0, 1005, 570, 148);
            this.text("Выход", 290, 1085, 38, "#fff", "center", 600);
            return;
        }

        // Build area: the three transparent component images are layered into one droid.
        this.drawDroid(state.selectedParts, 950, 1030, 1);

        this.image("metalButton", 0, 1005, 570, 148);
        this.text("Выход", 290, 1085, 38, "#fff", "center", 600);
        this.addHit("exit", 0, 1005, 570, 148);

        this.image("assembleButton", 1501, 925, 548, 228);
        this.text("Собрать", 1821, 1080, 40, "#fff", "center", 700);
        this.addHit("submit", 1501, 925, 548, 228);

        if (state.notification) {
            this.ctx.fillStyle = "rgba(25,15,8,.78)";
            this.ctx.fillRect(510, 35, 790, 74);
            this.text(state.notification, 905, 72, 25, "#ffd8a0");
        }
    }

    private drawGif(
        key: string,
        x: number,
        y: number,
        width: number,
        height: number,
        mode: "loop" | "once" | "hold" = "loop",
        startedAt = 0,
        crop?: GifCrop
    ): void {
        const animation = this.gifs.get(key);
        if (!animation) return;
        animation.draw(this.ctx, x, y, width, height, startedAt, mode, crop);
    }

    private drawSelectorGifArrows(x: number, y: number): void {
        const animation = this.gifs.get("arrow");
        if (!animation) return;
        // Левая стрелка — исходное направление GIF; правая — зеркальная копия.
        animation.draw(this.ctx, x + 7, y + 57, 55, 42, 0, "loop");
        this.ctx.save();
        this.ctx.translate(x + 345, 0);
        this.ctx.scale(-1, 1);
        animation.draw(this.ctx, 0, y + 57, 55, 42, 0, "loop");
        this.ctx.restore();
    }

    private drawSelector(asset: string, category: PartCategory, x: number, y: number): void {
        this.image(asset, x, y, 346, 161);
        this.addHit(`part:${category}:-1`, x - 5, y, 82, 161);
        this.addHit(`part:${category}:1`, x + 265, y, 86, 161);
    }

    private drawDroid(parts: DroidParts, cx: number, baseY: number, scale: number): void {
        const alpha = 1;
        const head = this.images.get(parts.head);
        const body = this.images.get(parts.body);
        const legs = this.images.get(parts.legs);
        // Layer order follows the intended assembly: legs at the back, then head,
        // and finally the torso. The torso slightly covers the lower edge of the head
        // to make the three transparent PNGs read as one assembled droid.
        if (legs) this.imageContain(parts.legs, cx - 255 * scale, baseY - 500 * scale, 510 * scale, 495 * scale, alpha);
        if (head) this.imageContain(parts.head, cx - 170 * scale, baseY - 660 * scale, 340 * scale, 218 * scale, alpha);
        if (body) this.imageContain(parts.body, cx - 190 * scale, baseY - 505 * scale, 380 * scale, 380 * scale, alpha);
    }

    private drawSuccess(state: GameState): void {
        this.hitAreas = [];
        // This PNG is a full-screen transparent overlay: it already contains the
        // dimmed scene and the correctly sized orange panel. Only the live text and
        // interaction zones are drawn here.
        // Затемнение боковых областей, не покрытых PNG
        this.ctx.fillStyle = "rgba(0, 0, 0, 0.298)";
        this.ctx.fillRect(0, 0, 80, H);
        this.ctx.fillRect(1968, 0, W - 1968, H);

// Основное окно с уже встроенным затемнением
        this.image("successModal", 80, 0, 1888, H);
        const panelCenterX = 1034;
        this.text("Дроид успешно собран!", panelCenterX, 468, 48, "#fff", "center", 700);
        this.text(`Набрано очков: ${state.lastReward}`, panelCenterX, 605, 42, "#fff", "center", 700);
        // Button captions sit in the lower cells, below the horizontal divider.
        this.text("Продолжить", 770, 780, 48, "#fff", "center", 700);
        this.text("Выход", 1287, 780, 48, "#fff", "center", 700);

        this.addHit("continue", 518, 682, 506, 195);
        this.addHit("timeout-exit", 1024, 682, 527, 195);
        // Sound remains available while a result modal is open.
        this.addHit("sound", 1436, 15, 120, 105);
    }

    private drawTimeout(state: GameState): void {
        this.hitAreas = [];
        this.ctx.fillStyle = "rgba(0,0,0,.68)"; this.ctx.fillRect(0, 0, W, H);
        this.ctx.fillStyle = "#f3922f"; this.ctx.strokeStyle = "#fff0d8"; this.ctx.lineWidth = 8;
        this.ctx.beginPath(); this.ctx.roundRect(450, 270, 1148, 620, 10); this.ctx.fill(); this.ctx.stroke();
        this.text("ВРЕМЯ ИСТЕКЛО!", W / 2, 405, 52, "#fff");
        this.text(`ОЧКИ СЕССИИ: ${state.sessionScore}`, W / 2, 520, 37, "#fff");
        this.ctx.strokeStyle = "rgba(135,75,25,.55)"; this.ctx.lineWidth = 3;
        this.ctx.beginPath(); this.ctx.moveTo(1024, 630); this.ctx.lineTo(1024, 890); this.ctx.stroke();
        this.text("Начать заново", 735, 760, 32, "#fff");
        this.text("Выход", 1310, 760, 32, "#fff");
        this.addHit("restart", 455, 640, 570, 250);
        this.addHit("timeout-exit", 1025, 640, 570, 250);
        this.addHit("sound", 1436, 15, 120, 105);
    }

    private drawExitConfirm(state: GameState): void {
        this.hitAreas = [];
        // The source overlay is 1888px wide, while the game canvas is now 16:9.
        // Extend its translucent dim layer into the uncovered side margins so
        // the confirmation state darkens the entire viewport without stretching
        // the panel or distorting the original artwork.
        this.ctx.fillStyle = "rgba(0, 0, 0, 0.298)";
        this.ctx.fillRect(0, 0, 80, H);
        this.ctx.fillRect(1968, 0, W - 1968, H);
        this.image("exitModal", 80, 0, 1888, H);

        const panelCenterX = 1034;
        this.text("Вы уверены?", panelCenterX, 500, 66, "#fff", "center", 700);
        this.text(`Текущий счёт: ${state.sessionScore}`, panelCenterX, 620, 54, "#fff", "center", 700);

        // In the Figma layout, captions are placed to the right of their icons.
        this.text("Да", 780, 790, 58, "#fff", "center", 700);
        this.text("Нет", 1345, 790, 58, "#fff", "center", 700);

        this.addHit("confirm-yes", 518, 682, 506, 195);
        this.addHit("confirm-no", 1024, 682, 527, 195);
    }


    private formatTime(seconds: number): string {
        const mins = Math.floor(seconds / 60);
        const secs = Math.floor(seconds % 60);
        return `${mins}:${String(secs).padStart(2, "0")}`;
    }
}
