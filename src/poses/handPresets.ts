import type { Quat } from '../doc/types';
import type { HumanBone } from '../rig/humanBones';
import { buildPose, type EulerDeg } from './poseBuilder';
import type { PosePreset } from './types';

interface FingerAngles {
  thumb: [EulerDeg, EulerDeg, EulerDeg];
  index: [EulerDeg, EulerDeg, EulerDeg];
  middle: [EulerDeg, EulerDeg, EulerDeg];
  ring: [EulerDeg, EulerDeg, EulerDeg];
  little: [EulerDeg, EulerDeg, EulerDeg];
}

function makeHandBones(a: FingerAngles): Partial<Record<HumanBone, Quat>> {
  return buildPose({
    bones: {
      leftThumbMetacarpal: a.thumb[0],
      leftThumbProximal: a.thumb[1],
      leftThumbDistal: a.thumb[2],
      leftIndexProximal: a.index[0],
      leftIndexIntermediate: a.index[1],
      leftIndexDistal: a.index[2],
      leftMiddleProximal: a.middle[0],
      leftMiddleIntermediate: a.middle[1],
      leftMiddleDistal: a.middle[2],
      leftRingProximal: a.ring[0],
      leftRingIntermediate: a.ring[1],
      leftRingDistal: a.ring[2],
      leftLittleProximal: a.little[0],
      leftLittleIntermediate: a.little[1],
      leftLittleDistal: a.little[2],
    },
  }).pose;
}

export const HAND_RELAXED = makeHandBones({
  thumb: [[8, -10, -12], [10, 0, 0], [8, 0, 0]],
  index: [[14, 0, 3], [18, 0, 0], [12, 0, 0]],
  middle: [[18, 0, 0], [22, 0, 0], [15, 0, 0]],
  ring: [[22, 0, -2], [26, 0, 0], [18, 0, 0]],
  little: [[26, 0, -4], [30, 0, 0], [22, 0, 0]],
});

export const HAND_OPEN = makeHandBones({
  thumb: [[-18, 8, 34], [-10, 0, 0], [-10, 0, 0]],
  index: [[-12, 0, 16], [-4, 0, 0], [-6, 0, 0]],
  middle: [[-12, 0, 2], [-4, 0, 0], [-6, 0, 0]],
  ring: [[-12, 0, -9], [-4, 0, 0], [-6, 0, 0]],
  little: [[-12, 0, -18], [-4, 0, 0], [-6, 0, 0]],
});

export const HAND_FIST = makeHandBones({
  thumb: [[28, -22, -38], [44, 0, 0], [52, 0, 0]],
  index: [[84, 0, -4], [94, 0, 0], [68, 0, 0]],
  middle: [[86, 0, 0], [96, 0, 0], [70, 0, 0]],
  ring: [[86, 0, 3], [96, 0, 0], [70, 0, 0]],
  little: [[84, 0, 6], [94, 0, 0], [68, 0, 0]],
});

export const HAND_POINT = makeHandBones({
  thumb: [[24, -20, -32], [38, 0, 0], [40, 0, 0]],
  index: [[-10, 0, 4], [-4, 0, 0], [-5, 0, 0]],
  middle: [[82, 0, 0], [94, 0, 0], [66, 0, 0]],
  ring: [[84, 0, 3], [96, 0, 0], [68, 0, 0]],
  little: [[84, 0, 6], [94, 0, 0], [68, 0, 0]],
});

export const HAND_GRIP = makeHandBones({
  thumb: [[22, -22, -36], [36, 0, 0], [42, 0, 0]],
  index: [[66, 0, -2], [78, 0, 0], [54, 0, 0]],
  middle: [[68, 0, 0], [80, 0, 0], [56, 0, 0]],
  ring: [[70, 0, 2], [80, 0, 0], [56, 0, 0]],
  little: [[70, 0, 4], [78, 0, 0], [54, 0, 0]],
});

export const HAND_PINCH = makeHandBones({
  thumb: [[24, -28, -32], [28, 0, 0], [30, 0, 0]],
  index: [[50, 0, -6], [52, 0, 0], [38, 0, 0]],
  middle: [[34, 0, -2], [40, 0, 0], [26, 0, 0]],
  ring: [[46, 0, -3], [52, 0, 0], [36, 0, 0]],
  little: [[56, 0, -5], [60, 0, 0], [42, 0, 0]],
});

export const HAND_CUP = makeHandBones({
  thumb: [[14, -20, -18], [22, 0, 0], [24, 0, 0]],
  index: [[36, 0, 4], [44, 0, 0], [28, 0, 0]],
  middle: [[40, 0, 0], [48, 0, 0], [32, 0, 0]],
  ring: [[42, 0, -3], [50, 0, 0], [34, 0, 0]],
  little: [[44, 0, -6], [50, 0, 0], [34, 0, 0]],
});

export const HAND_PEN = makeHandBones({
  thumb: [[20, -25, -34], [24, 0, 0], [22, 0, 0]],
  index: [[44, 0, -5], [54, 0, 0], [34, 0, 0]],
  middle: [[48, 0, 4], [58, 0, 0], [36, 0, 0]],
  ring: [[72, 0, 3], [84, 0, 0], [60, 0, 0]],
  little: [[76, 0, 6], [86, 0, 0], [62, 0, 0]],
});

export const HAND_PEACE = makeHandBones({
  thumb: [[26, -24, -36], [40, 0, 0], [44, 0, 0]],
  index: [[-10, 0, 14], [-4, 0, 0], [-5, 0, 0]],
  middle: [[-10, 0, -8], [-4, 0, 0], [-5, 0, 0]],
  ring: [[84, 0, 3], [96, 0, 0], [70, 0, 0]],
  little: [[84, 0, 6], [94, 0, 0], [68, 0, 0]],
});

export const HAND_THUMBS_UP = makeHandBones({
  thumb: [[-22, 8, 32], [-10, 0, 0], [-10, 0, 0]],
  index: [[84, 0, -3], [96, 0, 0], [70, 0, 0]],
  middle: [[86, 0, 0], [96, 0, 0], [70, 0, 0]],
  ring: [[86, 0, 3], [96, 0, 0], [70, 0, 0]],
  little: [[84, 0, 6], [94, 0, 0], [68, 0, 0]],
});

export const HAND_CLAW = makeHandBones({
  thumb: [[10, -20, 20], [48, 0, 0], [60, 0, 0]],
  index: [[-14, 0, 14], [82, 0, 0], [68, 0, 0]],
  middle: [[-14, 0, 2], [84, 0, 0], [68, 0, 0]],
  ring: [[-14, 0, -8], [84, 0, 0], [68, 0, 0]],
  little: [[-14, 0, -16], [80, 0, 0], [64, 0, 0]],
});

export const HAND_BLADE = makeHandBones({
  thumb: [[10, -14, -16], [6, 0, 0], [6, 0, 0]],
  index: [[-10, 0, -4], [-4, 0, 0], [-5, 0, 0]],
  middle: [[-10, 0, 0], [-4, 0, 0], [-5, 0, 0]],
  ring: [[-10, 0, 4], [-4, 0, 0], [-5, 0, 0]],
  little: [[-10, 0, 6], [-4, 0, 0], [-5, 0, 0]],
});

export const HAND_PRESETS: PosePreset[] = [
  {
    id: 'hand-relaxed',
    name: 'Relaxed',
    category: 'hands',
    tags: ['hand', 'relaxed', 'natural', 'idle', 'soft'],
    pose: HAND_RELAXED,
    rootOffset: [0, 0, 0],
    handOnly: true,
  },
  {
    id: 'hand-open',
    name: 'Open Spread',
    category: 'hands',
    tags: ['hand', 'open', 'spread', 'flat', 'wave', 'stop'],
    pose: HAND_OPEN,
    rootOffset: [0, 0, 0],
    handOnly: true,
  },
  {
    id: 'hand-fist',
    name: 'Fist',
    category: 'hands',
    tags: ['hand', 'fist', 'punch', 'clenched', 'fighting'],
    pose: HAND_FIST,
    rootOffset: [0, 0, 0],
    handOnly: true,
  },
  {
    id: 'hand-point',
    name: 'Pointing',
    category: 'hands',
    tags: ['hand', 'point', 'index', 'gesture', 'direction'],
    pose: HAND_POINT,
    rootOffset: [0, 0, 0],
    handOnly: true,
  },
  {
    id: 'hand-grip',
    name: 'Firm Grip',
    category: 'hands',
    tags: ['hand', 'grip', 'hold', 'weapon', 'sword', 'handle'],
    pose: HAND_GRIP,
    rootOffset: [0, 0, 0],
    handOnly: true,
  },
  {
    id: 'hand-pinch',
    name: 'Pinch',
    category: 'hands',
    tags: ['hand', 'pinch', 'delicate', 'pick', 'hold'],
    pose: HAND_PINCH,
    rootOffset: [0, 0, 0],
    handOnly: true,
  },
  {
    id: 'hand-cup',
    name: 'Holding a Cup',
    category: 'hands',
    tags: ['hand', 'cup', 'mug', 'glass', 'hold', 'cradle'],
    pose: HAND_CUP,
    rootOffset: [0, 0, 0],
    handOnly: true,
  },
  {
    id: 'hand-pen',
    name: 'Holding a Pen',
    category: 'hands',
    tags: ['hand', 'pen', 'pencil', 'write', 'draw', 'stylus'],
    pose: HAND_PEN,
    rootOffset: [0, 0, 0],
    handOnly: true,
  },
  {
    id: 'hand-peace',
    name: 'Peace / Victory',
    category: 'hands',
    tags: ['hand', 'peace', 'victory', 'two', 'v-sign', 'expressive'],
    pose: HAND_PEACE,
    rootOffset: [0, 0, 0],
    handOnly: true,
  },
  {
    id: 'hand-thumbs-up',
    name: 'Thumbs Up',
    category: 'hands',
    tags: ['hand', 'thumbs up', 'approve', 'good', 'gesture'],
    pose: HAND_THUMBS_UP,
    rootOffset: [0, 0, 0],
    handOnly: true,
  },
  {
    id: 'hand-claw',
    name: 'Tense / Claw',
    category: 'hands',
    tags: ['hand', 'claw', 'tense', 'grab', 'dramatic', 'magic'],
    pose: HAND_CLAW,
    rootOffset: [0, 0, 0],
    handOnly: true,
  },
  {
    id: 'hand-blade',
    name: 'Flat Hand / Chop',
    category: 'hands',
    tags: ['hand', 'blade', 'chop', 'karate', 'flat', 'salute'],
    pose: HAND_BLADE,
    rootOffset: [0, 0, 0],
    handOnly: true,
  },
];
