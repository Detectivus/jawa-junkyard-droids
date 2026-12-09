import type { DroidParts } from "../../models/Droid";

export interface ValidationResult {
  correct: boolean;
  correctPartsCount: number;
}

export class AssemblyValidator {
  validate(selectedParts: DroidParts, targetDroid: DroidParts): ValidationResult {
    let correctPartsCount = 0;
    if (selectedParts.head === targetDroid.head) correctPartsCount++;
    if (selectedParts.body === targetDroid.body) correctPartsCount++;
    if (selectedParts.legs === targetDroid.legs) correctPartsCount++;
    return { correct: correctPartsCount === 3, correctPartsCount };
  }
}
