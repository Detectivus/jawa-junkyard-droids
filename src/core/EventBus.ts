export type GameEvents = {
  "game:render": undefined;
  "game:start": undefined;
  "session:started": undefined;
  "timer:tick": number;
  "score:changed": number;
  "assembly:completed": { correct: boolean; reward: number };
  "time:expired": undefined;
  "session:finished": { totalScore: number; maxSessionScore: number };
  "sound:changed": boolean;
};

type Handler<T> = (payload: T) => void;

export class EventBus {
  private handlers = new Map<keyof GameEvents, Set<Handler<never>>>();

  on<K extends keyof GameEvents>(event: K, handler: Handler<GameEvents[K]>): () => void {
    if (!this.handlers.has(event)) this.handlers.set(event, new Set());
    this.handlers.get(event)!.add(handler as Handler<never>);
    return () => this.handlers.get(event)?.delete(handler as Handler<never>);
  }

  emit<K extends keyof GameEvents>(event: K, payload: GameEvents[K]): void {
    this.handlers.get(event)?.forEach((handler) => handler(payload as never));
  }
}
