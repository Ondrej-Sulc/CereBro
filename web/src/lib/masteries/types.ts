export type MasteryPreset = {
  id: string;
  slot: number;
  isDefense: boolean;
  name: string;
  // An absent key means unknown. Zero records a known uninvested mastery.
  ranks: Record<string, number>;
  revision: number;
  updatedAt: string;
  catalogVersion: string;
};
