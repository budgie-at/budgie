export const calculateRMS = (samples: Float32Array): number => {
    let sum = 0;
    for (const sample of samples) {
        sum += sample * sample;
    }

    return Math.sqrt(sum / samples.length);
};
