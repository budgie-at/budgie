import { MathUtils, Quaternion, Vector3 } from 'three';

import { STAGE_CATEGORIES } from '../constant/stage-categories.constant';
import { STAGE_SHOTS } from '../constant/stage-shots.constant';
import { StageSceneEnum } from '../enum/stage-scene.enum';

import type { StageCoinSlotInterface } from '../interface/stage-coin-slot.interface';
import type { StageCoinInterface } from '../interface/stage-coin.interface';
import type { StageFormationsInterface } from '../interface/stage-formations.interface';

const SEED = 7;
const KIND_SPAN = 0.98;
const TEXEL = 4;
const GOLDEN = Math.PI * (3 - Math.sqrt(5));
const LAND_COLUMNS = 256;
const LAND_ROWS = 128;
const LAND_SHARE = 0.27;
const RESTING: StageCoinInterface = { place: [0, 0, 0, 0], turn: [0, 0, 0, 1] };
const UP = new Vector3(0, 1, 0);
const GLOBE_RADIUS = 1.12;
const GLOBE_COIN_SIZE = 0.031;
const ORBIT_REACH = { near: 1.12, spread: 0.4, bias: 1.8 };
const ORBIT_HEIGHT = { center: -0.42, spread: 0.12 };
const ORBIT_COIN = { size: 0.018, spread: 0.06 };
const RING_RADIUS = 1.04;
const RING_COIN_SIZE = 0.26;
const RING_PLACES = 76;
const RING_GAP = 0.6;
const STORM_REACH = { near: 0.75, spread: 2.9, bias: 0.7 };
const STORM_DEPTH = { from: -3.8, spread: 4 };
const STORM_COIN = { size: 0.07, spread: 0.12 };
const TOWERS_COIN = { size: 0.148, thickness: 0.3, gap: 1.04 };
const TOWERS_STACKED_COINS = 392;
const TOWERS_PILES = 7;
const TOWERS_PILE_SPREAD = 2.06;
const TOWERS_FLOOR = -0.8;
const TOWERS_WOBBLE = 0.012;

const turnTo = (x: number, y: number, z: number): readonly number[] =>
    new Quaternion().setFromUnitVectors(UP, new Vector3(x, y, z).normalize()).toArray();

const isLand = (land: Uint8Array, latitude: number, longitude: number): boolean => {
    const row = Math.min(LAND_ROWS - 1, Math.floor((0.5 - latitude / Math.PI) * LAND_ROWS));
    const column = Math.floor((longitude / (2 * Math.PI) + 0.5) * LAND_COLUMNS) % LAND_COLUMNS;
    const bit = row * LAND_COLUMNS + column;

    return Math.floor((land[Math.floor(bit / 8)] ?? 0) / 2 ** (bit % 8)) % 2 > 0;
};

const findLandPoints = (count: number, land: Uint8Array): readonly (readonly number[])[] => {
    const points: number[][] = [];
    const candidates = Math.ceil(count / LAND_SHARE);

    for (let index = 0; index < candidates; index += 1) {
        const y = 1 - (2 * (index + 0.5)) / candidates;
        const angle = index * GOLDEN;
        const reach = Math.sqrt(1 - y * y);

        if (isLand(land, Math.asin(y), ((((angle + Math.PI) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) - Math.PI)) {
            points.push([Math.sin(angle) * reach, y, Math.cos(angle) * reach]);
        }
    }

    return points;
};

const splitCoins = (count: number): readonly StageCoinSlotInterface[] => {
    let category = 0;
    let rank = 0;
    let quota = Math.round(STAGE_CATEGORIES[0].share * count);
    let shareBefore = 0;

    return Array.from({ length: count }, () => {
        if (rank >= quota && category < STAGE_CATEGORIES.length - 1) {
            shareBefore += STAGE_CATEGORIES[category].share;
            category += 1;
            rank = 0;
            quota = Math.round(STAGE_CATEGORIES[category].share * count);
        }

        const slot = { category, quota, rank, shareBefore };

        rank += 1;

        return slot;
    });
};

const formGlobe = ([x = 0, y = 1, z = 0]: readonly number[]): StageCoinInterface => ({
    place: [x * GLOBE_RADIUS, y * GLOBE_RADIUS, z * GLOBE_RADIUS, GLOBE_COIN_SIZE],
    turn: turnTo(x, y, z)
});

const formOrbit = (random: () => number): StageCoinInterface => {
    const angle = random() * Math.PI * 2;
    const reach = ORBIT_REACH.near + random() ** ORBIT_REACH.bias * ORBIT_REACH.spread;

    return {
        place: [
            Math.cos(angle) * reach,
            ORBIT_HEIGHT.center + (random() - 0.5) * ORBIT_HEIGHT.spread,
            Math.sin(angle) * reach,
            ORBIT_COIN.size + random() ** 5 * ORBIT_COIN.spread
        ],
        turn: turnTo(random() - 0.5, 1, random() - 0.5)
    };
};

const formRing = ({ category, quota, rank, shareBefore }: StageCoinSlotInterface): StageCoinInterface => {
    const first = Math.round(shareBefore * RING_PLACES);
    const places = Math.round((shareBefore + STAGE_CATEGORIES[category].share) * RING_PLACES) - first - RING_GAP;
    const slot = Math.floor((rank * places) / quota);
    const isStrung = rank === 0 || slot > Math.floor(((rank - 1) * places) / quota);
    const around = ((first + slot + 0.5 + RING_GAP / 2) / RING_PLACES) * Math.PI * 2;

    return {
        place: [Math.sin(around) * RING_RADIUS, Math.cos(around) * RING_RADIUS, 0, isStrung ? RING_COIN_SIZE : 0.0001],
        turn: turnTo(Math.cos(around), -Math.sin(around), 0)
    };
};

const formStorm = (index: number, random: () => number): StageCoinInterface => {
    const angle = random() * Math.PI * 2;
    const reach = STORM_REACH.near + random() ** STORM_REACH.bias * STORM_REACH.spread;

    return {
        place: [
            Math.cos(angle) * reach,
            Math.sin(angle) * reach,
            STORM_DEPTH.from + random() * STORM_DEPTH.spread,
            index % 3 > 0 ? 0 : STORM_COIN.size + random() ** 3 * STORM_COIN.spread
        ],
        turn: turnTo(random() - 0.5, random() - 0.5, random() - 0.5)
    };
};

const formTowers = ({ category, rank }: StageCoinSlotInterface, count: number, random: () => number): StageCoinInterface => {
    const stacked = Math.floor((rank * TOWERS_STACKED_COINS) / count);
    const isStacked = rank === 0 || stacked > Math.floor(((rank - 1) * TOWERS_STACKED_COINS) / count);
    const pile = stacked % TOWERS_PILES;
    const angle = (pile / (TOWERS_PILES - 1)) * Math.PI * 2;
    const reach = pile === 0 ? 0 : TOWERS_PILE_SPREAD * TOWERS_COIN.size;
    const wobble = () => (random() - 0.5) * TOWERS_WOBBLE;
    const { at } = STAGE_CATEGORIES[category];

    return {
        place: [
            at.x + Math.cos(angle) * reach + wobble(),
            TOWERS_FLOOR + (Math.floor(stacked / TOWERS_PILES) + 0.5) * TOWERS_COIN.size * TOWERS_COIN.thickness * TOWERS_COIN.gap,
            at.z + Math.sin(angle) * reach + wobble(),
            isStacked ? TOWERS_COIN.size : 0.0001
        ],
        turn: turnTo(wobble() * 2, 1, wobble() * 2)
    };
};

export const buildFormations = (count: number, land: Uint8Array): StageFormationsInterface => {
    const rows = Object.keys(STAGE_SHOTS).length;
    const places = new Float32Array(count * rows * TEXEL);
    const turns = new Float32Array(count * rows * TEXEL);
    const kinds = new Float32Array(count);
    const seeds = [SEED];
    const random = () => MathUtils.seededRandom(seeds.pop());
    const landPoints = findLandPoints(count, land);
    const put = (row: StageSceneEnum, index: number, { place, turn }: StageCoinInterface) => {
        places.set(place, (row * count + index) * TEXEL);
        turns.set(turn, (row * count + index) * TEXEL);
    };

    splitCoins(count).forEach((slot, index) => {
        kinds[index] = slot.category + (slot.rank / slot.quota) * KIND_SPAN;
        put(StageSceneEnum.LAMP, index, { place: [random(), random(), random(), random()], turn: RESTING.turn });
        put(StageSceneEnum.BANK, index, RESTING);
        put(StageSceneEnum.HOME, index, RESTING);
        put(StageSceneEnum.TOWERS, index, formTowers(slot, count, random));
        put(StageSceneEnum.RING, index, formRing(slot));
        put(StageSceneEnum.STORM, index, formStorm(index, random));
        put(StageSceneEnum.PHONE, index, formOrbit(random));
        put(StageSceneEnum.GLOBE, index, formGlobe(landPoints[Math.floor((index * landPoints.length) / count)] ?? []));
    });

    return { places, turns, kinds, rows };
};
