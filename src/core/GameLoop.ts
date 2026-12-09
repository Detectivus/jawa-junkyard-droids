import type { EventBus } from "./EventBus";
import type { GameSession } from "./GameSession";

export class GameLoop {
  private frameId = 0;
  private previousTime = 0;

  constructor(private readonly session: GameSession, private readonly events: EventBus) {}

  start(): void {
    const frame = (time: number) => {
      const delta = this.previousTime === 0 ? 0 : Math.min((time - this.previousTime) / 1000, 0.1);
      this.previousTime = time;
      this.session.update(delta);
      this.events.emit("game:render", undefined);
      this.frameId = requestAnimationFrame(frame);
    };
    this.frameId = requestAnimationFrame(frame);
  }

  stop(): void {
    cancelAnimationFrame(this.frameId);
  }
}
