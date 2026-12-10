import type { LinearRgbInterface } from '../interface/linear-rgb.interface';
import type { OklabColorInterface } from '../interface/oklab-color.interface';

export const oklabToLinearRgb = ({ lightness, axisA, axisB }: OklabColorInterface): LinearRgbInterface => {
    const longCone = (lightness + 0.396_337_777_4 * axisA + 0.215_803_757_3 * axisB) ** 3;
    const mediumCone = (lightness - 0.105_561_345_8 * axisA - 0.063_854_172_8 * axisB) ** 3;
    const shortCone = (lightness - 0.089_484_177_5 * axisA - 1.291_485_548 * axisB) ** 3;

    return {
        red: 4.076_741_662_1 * longCone - 3.307_711_591_3 * mediumCone + 0.230_969_929_2 * shortCone,
        green: -1.268_438_004_6 * longCone + 2.609_757_401_1 * mediumCone - 0.341_319_396_5 * shortCone,
        blue: -0.004_196_086_3 * longCone - 0.703_418_614_7 * mediumCone + 1.707_614_701 * shortCone
    };
};
