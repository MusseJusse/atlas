// Manual snapshot of Unbiased Bob's own benchmarks, read from his Muse Glimmer 1.5 stream
// (episode dated 2026-12-18). Bob's pages are local files, so there is no upstream to sync.

export type Tier = '24gb' | '16gb' | 'cloud';

export const tierLabels = { '24gb': '24 GB', '16gb': '16 GB', cloud: 'Cloud' } as const satisfies Record<Tier, string>;

/** One BBW arm: a model, a quant or effort setting, and the VRAM tier it ran in. */
export type BbwArm = {
  id: string;
  model: string;
  setting: string;
  tier: Tier;
  /** Wall-clock hours to work the whole suite. */
  hours: number;
  /** Mean score, 0 to 1. */
  score: number;
  /** Bob printed this value. Every other point is read off his chart, to about ±0.005 and ±0.1 h. */
  exact?: true;
  /** Bob marks this arm provisional. */
  provisional?: true;
};

/** One BBC run: tasks graded fully correct, and the minute the agent stopped. */
export type BbcRun = { solved: number; stoppedAt: number };

export type BbcArm = {
  id: string;
  model: string;
  setting: string;
  runs: BbcRun[];
  /** Endpoints read off Bob's chart because his run table cut them off. */
  estimated?: true;
};

const minutes = (m: number, s: number) => m + s / 60;

const bbwArms: BbwArm[] = [
  { id: 'glimmer-1-5-xhigh', model: 'Glimmer 1.5 30B', setting: 'xhigh', tier: '24gb', hours: 3.6, score: 0.9601, exact: true },
  { id: 'qwen-4-high', model: 'Qwen 4 35B-A3B', setting: 'high', tier: '24gb', hours: 3.5, score: 0.955 },
  { id: 'inkling-2-mini-minimal', model: 'Inkling 2 Mini', setting: 'minimal', tier: '24gb', hours: 3.1, score: 0.94 },
  { id: 'qfn-iq3-xxs', model: 'QFN', setting: 'IQ3_XXS', tier: '24gb', hours: 4.7, score: 0.933 },
  { id: 'mistral-5-nano-high', model: 'Mistral 5 Nano', setting: 'high', tier: 'cloud', hours: 2.05, score: 0.953, provisional: true },
  // Bob's label for this arm was clipped on stream; "…ift 1.5" is all that was visible.
  { id: 'ift-1-5-qwen-3-8-iq3-s', model: '…ift 1.5 Qwen3.8-27B', setting: 'IQ3_S', tier: '16gb', hours: 5.5, score: 0.878 },
  { id: 'qwen-3-6-27b-ud-iq3-xxs', model: 'Qwen3.6-27B', setting: 'UD-IQ3_XXS', tier: '16gb', hours: 5.75, score: 0.879 },
  { id: 'qwen-3-8-27b-gsq-iq3-s', model: 'Qwen3.8-27B', setting: 'GSQ-RCO IQ3_S', tier: '16gb', hours: 7.75, score: 0.874 },
  { id: 'qwen-3-8-27b-q3-k-m', model: 'Qwen3.8-27B', setting: 'Q3_K_M', tier: '16gb', hours: 8.1, score: 0.833 },
  { id: 'glimmer-1-0-iq3-xxs', model: 'Glimmer 1.0 30B', setting: 'IQ3_XXS', tier: '16gb', hours: 10.2, score: 0.877 },
  { id: 'saluki-27b-iq2-mix', model: 'Saluki-27B', setting: 'GSQ-RCO IQ2-mix', tier: '16gb', hours: 12.1, score: 0.79 },
];

const bbcArms: BbcArm[] = [
  { id: 'glimmer-1-5-high', model: 'Glimmer 1.5', setting: 'high', runs: [{ solved: 73, stoppedAt: minutes(69, 43) }] },
  { id: 'glimmer-1-5-xhigh', model: 'Glimmer 1.5', setting: 'xhigh', runs: [{ solved: 71, stoppedAt: minutes(93, 55) }, { solved: 70, stoppedAt: minutes(64, 29) }] },
  { id: 'qwen-4-high', model: 'Qwen 4', setting: 'high', estimated: true, runs: [{ solved: 69, stoppedAt: 110.2 }, { solved: 68, stoppedAt: 85.4 }, { solved: 65, stoppedAt: 102.4 }, { solved: 62, stoppedAt: 71.3 }] },
  { id: 'glimmer-1-5-strength-0', model: 'Glimmer 1.5', setting: 'strength 0', runs: [{ solved: 65, stoppedAt: minutes(31, 47) }, { solved: 63, stoppedAt: minutes(36, 56) }] },
  { id: 'glimmer-1-5-medium', model: 'Glimmer 1.5', setting: 'medium', runs: [{ solved: 63, stoppedAt: minutes(38, 23) }, { solved: 64, stoppedAt: minutes(39, 6) }] },
  { id: 'glimmer-1-5-low', model: 'Glimmer 1.5', setting: 'low', runs: [{ solved: 60, stoppedAt: minutes(20, 36) }, { solved: 54, stoppedAt: minutes(27, 6) }] },
  // Bob lists 12 Glimmer 1.0 runs; the stream showed the high, low and medium ones.
  {
    id: 'glimmer-1-0',
    model: 'Glimmer 1.0',
    setting: 'all efforts',
    runs: [
      { solved: 32, stoppedAt: minutes(7, 20) }, { solved: 31, stoppedAt: minutes(7, 45) }, { solved: 30, stoppedAt: minutes(5, 40) },
      { solved: 23, stoppedAt: minutes(3, 10) }, { solved: 25, stoppedAt: minutes(2, 55) }, { solved: 23, stoppedAt: minutes(2, 35) },
      { solved: 32, stoppedAt: minutes(5, 25) }, { solved: 31, stoppedAt: minutes(5, 15) }, { solved: 32, stoppedAt: minutes(6, 40) },
    ],
  },
];

export const bobBench = {
  capturedAt: '2026-12-19',
  episode: 'Muse Glimmer 1.5',
  bbw: { tasks: 86, agent: 'pi 0.85.1', hardware: 'RTX 4090', arms: bbwArms },
  bbc: { tasks: 82, budgetMinutes: 120, arms: bbcArms },
};
