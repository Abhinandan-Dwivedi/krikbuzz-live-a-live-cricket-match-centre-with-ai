import { ExtraType } from '@prisma/client';

export interface GeneratedDelivery {
  isLegal: boolean;
  runsOffBat: number;
  extraRuns: number;
  totalRuns: number;
  extraType: ExtraType;
  isWicket: boolean;
  wicketType: string | null;
  label: string;
}

export function formatOvers(legalBalls: number): string {
  const completedOvers = Math.floor(legalBalls / 6);
  const remainingBalls = legalBalls % 6;
  return `${completedOvers}.${remainingBalls}`;
}

export function calculateRunRate(runs: number, legalBalls: number): number {
  if (legalBalls <= 0) {
    return 0;
  }
  return Number(((runs * 6) / legalBalls).toFixed(2));
}

export function calculateRequiredRunRate(
  targetRuns: number | null,
  currentRuns: number,
  legalBalls: number,
  maxOvers: number,
): number | null {
  if (targetRuns === null) {
    return null;
  }
  const runsNeeded = Math.max(0, targetRuns - currentRuns);
  const remainingBalls = Math.max(0, maxOvers * 6 - legalBalls);
  if (remainingBalls <= 0) {
    return runsNeeded > 0 ? 99.99 : 0;
  }
  return Number(((runsNeeded * 6) / remainingBalls).toFixed(2));
}

export function getShortBallLabel(delivery: {
  extraType: ExtraType;
  isWicket: boolean;
  totalRuns: number;
  runsOffBat: number;
}): string {
  if (delivery.isWicket) {
    return delivery.totalRuns > 0 ? `W+${delivery.totalRuns}` : 'W';
  }
  switch (delivery.extraType) {
    case ExtraType.WIDE:
      return delivery.totalRuns > 1 ? `${delivery.totalRuns}wd` : 'Wd';
    case ExtraType.NO_BALL:
      return delivery.runsOffBat > 0 ? `${delivery.runsOffBat}nb` : 'Nb';
    case ExtraType.BYE:
      return `${delivery.totalRuns}b`;
    case ExtraType.LEG_BYE:
      return `${delivery.totalRuns}lb`;
    default:
      return String(delivery.runsOffBat);
  }
}

/**
 * Deterministic-seeded or weighted realistic cricket delivery generator.
 * Uses a deterministic LCG mixed with sequence number so deliveries are reproducible
 * for a given seed while maintaining realistic T10/T20 scoring distributions.
 */
export function generateRealisticDelivery(seed: number, context?: { wickets: number; over: number }): GeneratedDelivery {
  // Linear congruential mix for repeatable pseudo-random roll in [0, 1000)
  const mixed = Math.abs((seed * 1664525 + 1013904223) % 2147483647);
  const roll = mixed % 1000;

  // Slightly higher aggression in later overs
  const lateOverBoost = context && context.over >= 7 ? 35 : 0;
  const wicketSuppress = context && context.wickets >= 8 ? 20 : 0;

  if (roll < 260) {
    return {
      isLegal: true,
      runsOffBat: 0,
      extraRuns: 0,
      totalRuns: 0,
      extraType: ExtraType.NONE,
      isWicket: false,
      wicketType: null,
      label: '0',
    };
  }
  if (roll < 560 - lateOverBoost) {
    return {
      isLegal: true,
      runsOffBat: 1,
      extraRuns: 0,
      totalRuns: 1,
      extraType: ExtraType.NONE,
      isWicket: false,
      wicketType: null,
      label: '1',
    };
  }
  if (roll < 680) {
    return {
      isLegal: true,
      runsOffBat: 2,
      extraRuns: 0,
      totalRuns: 2,
      extraType: ExtraType.NONE,
      isWicket: false,
      wicketType: null,
      label: '2',
    };
  }
  if (roll < 705) {
    return {
      isLegal: true,
      runsOffBat: 3,
      extraRuns: 0,
      totalRuns: 3,
      extraType: ExtraType.NONE,
      isWicket: false,
      wicketType: null,
      label: '3',
    };
  }
  if (roll < 825) {
    return {
      isLegal: true,
      runsOffBat: 4,
      extraRuns: 0,
      totalRuns: 4,
      extraType: ExtraType.NONE,
      isWicket: false,
      wicketType: null,
      label: '4',
    };
  }
  if (roll < 895 + Math.floor(lateOverBoost / 2)) {
    return {
      isLegal: true,
      runsOffBat: 6,
      extraRuns: 0,
      totalRuns: 6,
      extraType: ExtraType.NONE,
      isWicket: false,
      wicketType: null,
      label: '6',
    };
  }
  if (roll < 935 - wicketSuppress) {
    const wicketTypes = ['Caught', 'Bowled', 'LBW', 'Caught behind', 'Run Out'];
    const wicketType = wicketTypes[mixed % wicketTypes.length] ?? 'Caught';
    return {
      isLegal: true,
      runsOffBat: 0,
      extraRuns: 0,
      totalRuns: 0,
      extraType: ExtraType.NONE,
      isWicket: true,
      wicketType,
      label: 'W',
    };
  }
  if (roll < 960) {
    const wideExtra = mixed % 11 === 0 ? 2 : 1;
    return {
      isLegal: false,
      runsOffBat: 0,
      extraRuns: wideExtra,
      totalRuns: wideExtra,
      extraType: ExtraType.WIDE,
      isWicket: false,
      wicketType: null,
      label: wideExtra > 1 ? `${wideExtra}wd` : 'Wd',
    };
  }
  if (roll < 978) {
    const nbBatRuns = mixed % 5 === 0 ? 4 : mixed % 3 === 0 ? 1 : 0;
    return {
      isLegal: false,
      runsOffBat: nbBatRuns,
      extraRuns: 1,
      totalRuns: 1 + nbBatRuns,
      extraType: ExtraType.NO_BALL,
      isWicket: false,
      wicketType: null,
      label: nbBatRuns > 0 ? `${nbBatRuns}nb` : 'Nb',
    };
  }
  if (roll < 989) {
    return {
      isLegal: true,
      runsOffBat: 0,
      extraRuns: 1,
      totalRuns: 1,
      extraType: ExtraType.BYE,
      isWicket: false,
      wicketType: null,
      label: '1b',
    };
  }

  const lbRuns = mixed % 4 === 0 ? 2 : 1;
  return {
    isLegal: true,
    runsOffBat: 0,
    extraRuns: lbRuns,
    totalRuns: lbRuns,
    extraType: ExtraType.LEG_BYE,
    isWicket: false,
    wicketType: null,
    label: `${lbRuns}lb`,
  };
}
