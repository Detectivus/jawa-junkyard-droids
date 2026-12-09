import type { EventBus } from "../../core/EventBus";
import type { GameState } from "../../core/GameState";
import type { AudioController } from "../Audio/AudioController";
import type { CanvasRenderer } from "../Renderer/CanvasRenderer";
import type { PartCategory } from "../../models/Droid";

export class HUD {
    private pointer = { x: 0, y: 0 };
    private readonly hitAreas: Array<{ id: string; x: number; y: number; w: number; h: number }> = [];

    constructor(
        private readonly canvas: HTMLCanvasElement,
        private readonly renderer: CanvasRenderer,
        private readonly state: GameState,
        private readonly events: EventBus,
        private readonly audio: AudioController
    ) {
    }

    attach(): void {
        this.canvas.addEventListener("pointermove", (event) => {
            this.pointer = this.renderer.toLogicalPoint(event);
        });
        this.canvas.addEventListener("pointerdown", (event) => {
            this.pointer = this.renderer.toLogicalPoint(event);
            this.hitAreas.splice(0, this.hitAreas.length, ...this.renderer.getHitAreas());
            this.handleClick(this.pointer.x, this.pointer.y);
        });
        window.addEventListener("keydown", (event) => this.handleKey(event));
    }

    private handleKey(event: KeyboardEvent): void {
        if (this.state.screen !== "assembly") return;
        const map: Record<string, PartCategory | undefined> = {
            ArrowUp: "head", ArrowDown: "legs", ArrowLeft: "body", ArrowRight: "body"
        };
        const category = map[event.key];
        if (!category) return;
        event.preventDefault();
        const direction: -1 | 1 = event.key === "ArrowLeft" || event.key === "ArrowUp" ? -1 : 1;
        this.change(category, direction);
    }

    private handleClick(x: number, y: number): void {
        // Hit areas are recreated by the renderer before each frame.
        const area = this.hitAreas.find((item) => x >= item.x && x <= item.x + item.w && y >= item.y && y <= item.y + item.h);
        if (!area) return;
        this.audio.playClick();

        switch (area.id) {
            case "start": this.state.screen = "memorization"; this.events.emit("game:start", undefined); this.startGame(); break;
            case "tutorial": window.dispatchEvent(new CustomEvent("jawa:tutorial")); break;
            case "tutorial-next": window.dispatchEvent(new CustomEvent("jawa:tutorial-next")); break;
            case "tutorial-start": window.dispatchEvent(new CustomEvent("jawa:tutorial-start")); break;
            case "tutorial-menu": window.dispatchEvent(new CustomEvent("jawa:tutorial-menu")); break;
            case "sound": this.toggleSound(); break;
            case "retry-load": this.events.emit("game:render", undefined); window.dispatchEvent(new CustomEvent("jawa:retry-load")); break;
            case "submit": this.submit(); break;
            case "exit": window.dispatchEvent(new CustomEvent("jawa:exit")); break;
            case "confirm-yes": window.dispatchEvent(new CustomEvent("jawa:finish-session")); break;
            case "confirm-no": window.dispatchEvent(new CustomEvent("jawa:cancel-exit")); break;
            case "continue": window.dispatchEvent(new CustomEvent("jawa:continue")); break;
            case "restart": window.dispatchEvent(new CustomEvent("jawa:restart")); break;
            case "timeout-exit": window.dispatchEvent(new CustomEvent("jawa:finish-session")); break;
            default:
                if (area.id.startsWith("part:")) {
                    const [, category, direction] = area.id.split(":");
                    this.change(category as PartCategory, Number(direction) as -1 | 1);
                }
        }
    }

    private startGame(): void {
        window.dispatchEvent(new CustomEvent("jawa:start-session"));
    }

    private toggleSound(): void {
        this.state.soundEnabled = !this.state.soundEnabled;
        this.audio.setEnabled(this.state.soundEnabled);
        this.events.emit("sound:changed", this.state.soundEnabled);
        window.dispatchEvent(new CustomEvent("jawa:toggle-sound"));
    }

    private submit(): void {
        window.dispatchEvent(new CustomEvent("jawa:submit"));
    }

    private change(category: PartCategory, direction: -1 | 1): void {
        window.dispatchEvent(new CustomEvent("jawa:change-part", { detail: { category, direction } }));
    }

    addHitArea(id: string, x: number, y: number, w: number, h: number): void {
        this.hitAreas.push({ id, x, y, w, h });
    }

    clearHitAreas(): void {
        this.hitAreas.length = 0;
    }

    getHitAreas(): ReadonlyArray<{ id: string; x: number; y: number; w: number; h: number }> {
        return this.hitAreas;
    }
}
