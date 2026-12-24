export type ModifierId = 'rain' | 'rush' | 'escalators';

export interface Modifier {
  id: ModifierId;
  name: string;
  blurb: string;
  /** How many more people are about, as a multiple. */
  crowd: number;
  /** How quickly the player changes direction outdoors, as a multiple. Below 1 is slippery. */
  grip: number;
  /** No escalator runs today. The lift is guaranteed to work instead, so there is always a choice. */
  noEscalators: boolean;
  /** Extra time on the clock, as a fraction. */
  timeBonus: number;
}

/** What is special about a daily commute. Ordinary commutes have none. */
export const MODIFIERS: Record<ModifierId, Modifier> = {
  rain: {
    id: 'rain',
    name: 'Rain',
    blurb: 'Pavements and crossings are slippery: start your turns early. It is dry indoors.',
    crowd: 1,
    grip: 0.4,
    noEscalators: false,
    timeBonus: 0.08,
  },
  rush: {
    id: 'rush',
    name: 'Rush hour',
    blurb: 'Everybody is out, and nobody is looking up. A few extra seconds on the clock.',
    crowd: 1.25,
    grip: 1,
    noEscalators: false,
    timeBonus: 0.12,
  },
  escalators: {
    id: 'escalators',
    name: 'Escalator strike',
    blurb: 'Every escalator is out of order. The lift works, or there are always the stairs.',
    crowd: 1,
    grip: 1,
    noEscalators: true,
    timeBonus: 0.05,
  },
};

export function isModifier(v: unknown): v is ModifierId {
  return typeof v === 'string' && Object.hasOwn(MODIFIERS, v);
}
