const LABEL_OFFSET = 18;
const AXIS_LABEL_BAND = 16;
const BELOW_LINE_OFFSET = 4;

export const resolveYieldChartLabelTop = (lineY: number) =>
    lineY - LABEL_OFFSET >= AXIS_LABEL_BAND ? lineY - LABEL_OFFSET : lineY + BELOW_LINE_OFFSET;
