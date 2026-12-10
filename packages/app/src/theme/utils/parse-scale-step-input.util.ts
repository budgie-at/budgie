import { isPositiveNumber } from '@rnw-community/shared';

const MAX_SCALE_STEP_PX = 200;

export const parseScaleStepInput = (text: string): number | null => {
    const value = Number.parseFloat(text);

    return isPositiveNumber(value) && value <= MAX_SCALE_STEP_PX ? value : null;
};
