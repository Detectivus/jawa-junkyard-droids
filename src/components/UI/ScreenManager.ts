import type { GameScreen } from "../../models/Droid";

export class ScreenManager {
  show(screen: GameScreen): void {
    document.body.dataset.screen = screen;
  }
}
