import { FileLoader, ImageBitmapLoader } from 'three';

import { createStage } from './create-stage.util';

import type { StageOptionsInterface } from '../interface/stage-options.interface';
import type { StageInterface } from '../interface/stage.interface';

const unpack = async (packed: ArrayBuffer): Promise<ArrayBuffer> =>
    new Response(new Blob([packed]).stream().pipeThrough(new window.DecompressionStream('gzip'))).arrayBuffer();

export const loadStage = async (
    options: Omit<StageOptionsInterface, 'lamp' | 'land' | 'pictures'>,
    screens: readonly string[]
): Promise<StageInterface> => {
    const { signal } = options;
    const files = new FileLoader<ArrayBuffer>().setResponseType('arraybuffer');
    const images = new ImageBitmapLoader().setOptions({ premultiplyAlpha: 'default' });

    signal.throwIfAborted();
    signal.addEventListener('abort', () => void images.abort());

    const [lamp, land, pictures] = await Promise.all([
        files.loadAsync('/stage/lamp.bin').then(unpack),
        files.loadAsync('/stage/land.bin'),
        Promise.all(
            screens.map(async screen => {
                const picture = await images.loadAsync(screen);

                signal.addEventListener('abort', () => void picture.close());

                if (signal.aborted) {
                    picture.close();
                }

                return picture;
            })
        )
    ]);

    signal.throwIfAborted();

    const stage = createStage({ ...options, lamp, land, pictures });

    await stage.warmUp();

    return stage;
};
