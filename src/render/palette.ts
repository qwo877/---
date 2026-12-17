import * as THREE from 'three';

export const PALETTE = {
  paper: new THREE.Color('#f2ebdd'),
  paperWarm: new THREE.Color('#ebe1cc'),
  inkPale: new THREE.Color('#b9b3a6'),
  inkMid: new THREE.Color('#7a756c'),
  inkDeep: new THREE.Color('#5e5a54'),
  inkBlack: new THREE.Color('#1e1d1b'),
  vermilion: new THREE.Color('#c8352e'),
  azure: new THREE.Color('#3fb6c8'),
  gold: new THREE.Color('#d9a93f'),
  robe: new THREE.Color('#f7f4ec'),
  skin: new THREE.Color('#efe0cc'),
};

/** 時辰：調整光向、霧距與紙色 */
export interface TimeOfDay {
  name: string;
  sunDir: THREE.Vector3;
  paper: THREE.Color;
  fogNear: number;
  fogFar: number;
  sunColor: THREE.Color;
}

export const TIMES: TimeOfDay[] = [
  {
    name: '辰時',
    sunDir: new THREE.Vector3(-0.5, 0.75, -0.45).normalize(),
    paper: new THREE.Color('#f2ebdd'),
    fogNear: 60, fogFar: 520,
    sunColor: new THREE.Color('#c8352e'),
  },
  {
    name: '午時',
    sunDir: new THREE.Vector3(0.2, 0.95, -0.2).normalize(),
    paper: new THREE.Color('#f4efe4'),
    fogNear: 80, fogFar: 640,
    sunColor: new THREE.Color('#d9a93f'),
  },
  {
    name: '酉時',
    sunDir: new THREE.Vector3(0.7, 0.35, -0.6).normalize(),
    paper: new THREE.Color('#eedfc6'),
    fogNear: 40, fogFar: 420,
    sunColor: new THREE.Color('#c8352e'),
  },
];
