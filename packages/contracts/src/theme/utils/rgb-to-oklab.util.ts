import { linearizeChannel } from './linearize-channel.util';

import type { OklabColorInterface } from '../interface/oklab-color.interface';
import type { RgbaColorInterface } from '../interface/rgba-color.interface';

export const rgbToOklab = ({ red, green, blue }: RgbaColorInterface): OklabColorInterface => {
    const linearRed = linearizeChannel(red);
    const linearGreen = linearizeChannel(green);
    const linearBlue = linearizeChannel(blue);
    const longCone = Math.cbrt(0.412_221_470_8 * linearRed + 0.536_332_536_3 * linearGreen + 0.051_445_992_9 * linearBlue);
    const mediumCone = Math.cbrt(0.211_903_498_2 * linearRed + 0.680_699_545_1 * linearGreen + 0.107_396_956_6 * linearBlue);
    const shortCone = Math.cbrt(0.088_302_461_9 * linearRed + 0.281_718_837_6 * linearGreen + 0.629_978_700_5 * linearBlue);

    return {
        lightness: 0.210_454_255_3 * longCone + 0.793_617_785 * mediumCone - 0.004_072_046_8 * shortCone,
        axisA: 1.977_998_495_1 * longCone - 2.428_592_205 * mediumCone + 0.450_593_709_9 * shortCone,
        axisB: 0.025_904_037_1 * longCone + 0.782_771_766_2 * mediumCone - 0.808_675_766 * shortCone
    };
};
