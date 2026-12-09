export class ScoreCalculator {
  private readonly baseScore = 500;
  private readonly timeMultiplier = 15;

  calculate(timeLeft: number): number {
    return this.baseScore + this.timeMultiplier * Math.max(0, Math.floor(timeLeft));
  }
}
