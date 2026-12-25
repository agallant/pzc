import type { ModifierId } from './modifiers';
import type { PersonaId } from './personas';

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export type WallKind = 'building' | 'pillar' | 'planter' | 'bench' | 'vending' | 'gate' | 'barrier' | 'train' | 'shaft';
export interface Wall extends Rect {
  kind: WallKind;
}

export type FloorKind = 'pavement' | 'road' | 'concourse' | 'platform' | 'train' | 'stairs' | 'escalator';
export interface Zone extends Rect {
  floor: FloorKind;
}

export type DecorKind =
  | 'crosswalk'
  | 'yellowLine'
  | 'sign'
  | 'gateLight'
  | 'doorMarker'
  | 'signal'
  | 'forkSign'
  | 'floorLine'
  | 'notice'
  | 'lift';
export interface Decor extends Rect {
  kind: DecorKind;
  text?: string;
  sub?: string;
  arrow?: 'left' | 'right';
  chip?: string;
  /** For signals: index into Level.crossings. For gate lights: 1 = open, 0 = out of order. */
  index?: number;
}

export type ZombieKind = 'shuffler' | 'stopper' | 'streamer' | 'waiter' | 'queue' | 'rider' | 'pram' | 'dancer';
export interface ZombieSpec {
  kind: ZombieKind;
  x: number;
  y: number;
  heading: number;
  speed: number;
  /** Heading drift in rad/s: how much the zombie weaves while poking at the screen. */
  weave: number;
  lane: Rect;
  skin: number;
}

export interface PickupSpec {
  type: 'coin' | 'coffee';
  x: number;
  y: number;
}

export interface Crossing {
  /** The roadway band the cars drive through. */
  road: Rect;
  /** Seconds of green for pedestrians, then for cars. */
  pedGreen: number;
  carGreen: number;
  offset: number;
}

export type SignMode = 'clear' | 'local' | 'missing';

export interface LiftSpec {
  from: Rect;
  to: Rect;
  working: boolean;
}

/** A loudspeaker message that turns the station hall's crowd round, once, when the player gets there. */
export interface Announcement {
  /** The hall it can be heard in. It plays when the player comes in from the south. */
  hall: Rect;
}

export type ThemeId = 'sakura' | 'hangang' | 'jade' | 'rhine' | 'fjord' | 'canal';

export interface Level {
  persona: PersonaId;
  /** Today's twist, on daily commutes. */
  modifier: ModifierId | null;
  /** Platform the player's train leaves from. */
  platform: number;
  signMode: SignMode | null;
  lift: LiftSpec | null;
  /** The cul-de-sac behind the wrong sign, if there is a fork. */
  wrongWay: Rect | null;
  number: number;
  seed: number;
  theme: ThemeId;
  from: string;
  to: string;
  /** Car and door the player must reach, e.g. "Car 4". */
  car: number;
  width: number;
  height: number;
  spawn: { x: number; y: number };
  goal: Rect;
  timeLimit: number;
  zones: Zone[];
  walls: Wall[];
  decor: Decor[];
  zombies: ZombieSpec[];
  pickups: PickupSpec[];
  crossings: Crossing[];
  announcement: Announcement | null;
}
