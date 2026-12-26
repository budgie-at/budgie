import { Vector2 } from 'three';

import { StageSceneEnum } from '../enum/stage-scene.enum';

import type { StoryRoomInterface } from '../interface/story-room.interface';
import type { Vector3 } from 'three';

export class StageMoment {
    private static readonly scrollRate = { follow: 8, catchUp: 6, dwell: 0.42 };
    private static readonly pointerRate = 9;
    private static readonly heatRate = { cooling: 1.1, greetingSeconds: 2.4 };
    private static readonly tall = { aspect: 0.9 };
    private static readonly puffing = { speed: 0.8, end: 1.6, start: 0.01, heat: 0.55 };

    readonly aim;
    readonly corner = new Vector2();
    aspect = 1;
    bleed = 1;
    greeting = 0;
    heat = 0;
    progress = 0;
    puff = 0;
    rooms: readonly StoryRoomInterface[] = [];
    scroll = 0;
    seconds = 0;
    private goal = 0;

    constructor(readonly pointer: Vector3) {
        this.aim = pointer.clone();
    }

    get from(): StageSceneEnum {
        return Math.min(Math.floor(this.progress), StageSceneEnum.HOME);
    }

    get isTall(): boolean {
        return this.aspect < StageMoment.tall.aspect;
    }

    get local(): number {
        return this.progress - this.from;
    }

    get to(): StageSceneEnum {
        return Math.min(this.from + 1, StageSceneEnum.HOME);
    }

    advance(seconds: number, delta: number) {
        const follow =
            1 - Math.exp(-delta * StageMoment.scrollRate.follow * (1 + Math.abs(this.goal - this.scroll) * StageMoment.scrollRate.catchUp));
        const lived = seconds - this.seconds;

        this.seconds = seconds;
        this.scroll += (this.goal - this.scroll) * follow;
        this.progress = StageMoment.dwellOnPhone(this.scroll);
        this.pointer.lerp(this.aim, 1 - Math.exp(-delta * StageMoment.pointerRate));
        this.heat *= Math.exp(-lived * StageMoment.heatRate.cooling);
        this.greeting = Math.min(1, this.greeting + lived / StageMoment.heatRate.greetingSeconds);
        this.puff = this.puff > 0 ? this.puff + lived * StageMoment.puffing.speed : 0;
        this.puff = this.puff > StageMoment.puffing.end ? 0 : this.puff;
    }

    rub(strength: number) {
        this.heat = Math.min(1, this.heat + strength);
        this.puff = this.puff === 0 && this.heat > StageMoment.puffing.heat ? StageMoment.puffing.start : this.puff;
    }

    seek(progress: number, instant: boolean) {
        this.goal = progress;
        this.scroll = instant ? progress : this.scroll;
    }

    rewind() {
        this.seek(0, true);
        this.greeting = 0;
        this.seconds = 0;
    }

    private static dwellOnPhone(scroll: number): number {
        const since = scroll - StageSceneEnum.PHONE;

        return since > 0 && since < StageSceneEnum.BANK - StageSceneEnum.PHONE
            ? StageSceneEnum.PHONE + Math.max(0, since - StageMoment.scrollRate.dwell) / (1 - StageMoment.scrollRate.dwell)
            : scroll;
    }
}
