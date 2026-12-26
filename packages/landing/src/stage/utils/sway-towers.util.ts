const SWAY = { speed: 0.22, angle: 0.16 };

export const swayTowers = (seconds: number, away: number): number => Math.sin(seconds * SWAY.speed) * SWAY.angle + away * 0.5;
