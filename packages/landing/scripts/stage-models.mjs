import { writeFile } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';

const LAMP_PATH =
    'M 570.951 404.309 C 560.063 407.372, 557.396 410.562, 549.594 429.858 C 525.712 488.926, 464.241 510.375, 395.995 483.454 C 381.051 477.559, 368.270 471.309, 343.475 457.771 C 304.920 436.721, 289.727 431.267, 267 430.317 C 201.472 427.580, 161.559 484.918, 189.492 541.666 C 208.770 580.832, 248.507 608.942, 317.785 632.421 C 354.641 644.911, 360.947 649.343, 386.999 681.061 C 415.435 715.682, 437.498 730.466, 477.262 741.544 C 500.692 748.071, 486.195 766.815, 455.231 770.027 C 450.133 770.556, 444.475 771.610, 442.658 772.369 C 423.003 780.582, 422.592 809.326, 442 818.397 C 446.490 820.495, 446.794 820.501, 573.442 820.765 C 717.672 821.066, 707.847 821.594, 716.066 813.105 C 728.295 800.473, 724.659 779.832, 709.018 773.103 C 706.270 771.921, 699.138 770.310, 693.170 769.522 C 671.528 766.668, 657.439 757.597, 661.062 748.850 C 662.707 744.880, 665.360 743.688, 681.601 739.627 C 712.053 732.013, 740.441 718.109, 768.213 697.206 C 835.171 646.809, 861.643 566.039, 828 514.791 C 811.797 490.110, 785.605 476.166, 749.148 472.812 C 728.099 470.875, 700.150 473.837, 677.543 480.400 C 661.407 485.084, 652.898 483.396, 648.964 474.729 C 646.609 469.541, 646.530 463.949, 648.593 448.458 C 651.875 423.812, 647.926 411.766, 634.632 405.868 C 629.766 403.710, 628.098 403.577, 602.500 403.311 C 582.854 403.106, 574.261 403.378, 570.951 404.309 M 248.581 485.949 C 234.062 491.810, 230.131 504.579, 237.925 520.566 C 242.157 529.248, 257.691 545.160, 269.500 552.909 C 284.943 563.043, 311.167 574.361, 331.287 579.574 C 348.620 584.066, 348.895 573.595, 332.314 540.566 C 319.239 514.523, 300.129 495.312, 279.414 487.390 C 269.856 483.734, 255.707 483.073, 248.581 485.949 M 678.360 554.476 C 652.726 559.129, 636.738 572.886, 630.683 595.500 C 625.404 615.215, 618 654.611, 618 662.985 C 618 672.552, 623.683 675.989, 639.500 675.989 C 694.818 675.987, 744.718 635.687, 742.823 592.545 C 741.512 562.685, 716.034 547.639, 678.360 554.476';
const BOX = { x: 150, y: 380, size: 720 };
const RASTER = 480;
const CELLS = 104;
const DEPTH_CELLS = 50;
const BLUR = 1.5;
const LEVEL = 0.46;
const SMOOTH_PASSES = 30;
const UNIT = 340;
const FOOT_TOP = 742;
const FOOT_CENTER = 575;

const step = BOX.size / RASTER;
const edges = LAMP_PATH.split('M')
    .slice(1)
    .flatMap(contour => {
        const numbers = contour.match(/-?[\d.]+/gu).map(Number);
        const outline = [[numbers[0], numbers[1]]];

        for (let i = 2; i < numbers.length; i += 6) {
            const [ax, ay] = outline.at(-1);
            const [bx, by, cx, cy, dx, dy] = numbers.slice(i, i + 6);

            for (let k = 1; k <= 12; k += 1) {
                const t = k / 12;
                const s = 1 - t;

                outline.push([
                    s ** 3 * ax + 3 * s * s * t * bx + 3 * s * t * t * cx + t ** 3 * dx,
                    s ** 3 * ay + 3 * s * s * t * by + 3 * s * t * t * cy + t ** 3 * dy
                ]);
            }
        }

        return outline.map((point, i) => [point, outline[(i + 1) % outline.length]]);
    });
const inside = new Float32Array(RASTER * RASTER);

for (let row = 0; row < RASTER; row += 1) {
    const y = BOX.y + (row + 0.5) * step;
    const crossings = edges
        .filter(([a, b]) => a[1] > y !== b[1] > y)
        .map(([a, b]) => a[0] + ((y - a[1]) / (b[1] - a[1])) * (b[0] - a[0]))
        .sort((a, b) => a - b);

    for (let k = 0; k + 1 < crossings.length; k += 2) {
        for (let column = 0; column < RASTER; column += 1) {
            const x = BOX.x + (column + 0.5) * step;

            if (x > crossings[k] && x < crossings[k + 1]) {
                inside[row * RASTER + column] = 1;
            }
        }
    }
}

const height = new Float32Array(RASTER * RASTER);

for (let sweep = 0; sweep < 900; sweep += 1) {
    for (let y = 1; y < RASTER - 1; y += 1) {
        for (let x = 1 + ((y + sweep) % 2); x < RASTER - 1; x += 2) {
            const i = y * RASTER + x;

            if (inside[i] > 0.5) {
                const relaxed = (height[i - 1] + height[i + 1] + height[i - RASTER] + height[i + RASTER] + 4 * step * step) / 4;

                height[i] += 1.94 * (relaxed - height[i]);
            }
        }
    }
}

const outsideDistance = Float32Array.from(inside, value => (value > 0.5 ? 0 : 1e6));

for (const [from, to, dir] of [
    [0, RASTER * RASTER, -1],
    [RASTER * RASTER - 1, -1, 1]
]) {
    for (let i = from; i !== to; i -= dir) {
        for (const [offset, cost] of [
            [dir, step],
            [dir * RASTER, step],
            [dir * (RASTER + 1), step * Math.SQRT2],
            [dir * (RASTER - 1), step * Math.SQRT2]
        ]) {
            const near = outsideDistance[i + offset];

            if (near !== undefined && near + cost < outsideDistance[i]) {
                outsideDistance[i] = near + cost;
            }
        }
    }
}

const relief = Float32Array.from(height, (value, i) => (inside[i] > 0.5 ? value : -outsideDistance[i] * 70));

const sample = (x, y) => {
    const px = Math.min(Math.max((x - BOX.x) / step - 0.5, 0), RASTER - 1.001);
    const py = Math.min(Math.max((y - BOX.y) / step - 0.5, 0), RASTER - 1.001);
    const ix = Math.floor(px);
    const iy = Math.floor(py);
    const fx = px - ix;
    const fy = py - iy;
    const at = (ax, ay) => relief[(iy + ay) * RASTER + ix + ax];

    return (at(0, 0) * (1 - fx) + at(1, 0) * fx) * (1 - fy) + (at(0, 1) * (1 - fx) + at(1, 1) * fx) * fy;
};

const footRadius = y => {
    const rim = Math.sqrt(Math.max(0, 1 - ((y - 796) / 25) ** 2));
    const stem = 62 + 40 * Math.min(Math.max((y - 736) / 40, 0), 1) ** 2;

    return y < FOOT_TOP - 12 || y > 821 ? -1 : Math.max(y < 790 ? stem : 0, rim > 0 ? 112 + 30 * rim : 0);
};

const solid = (x, y, z) => {
    const body = sample(x, y) - z * z;
    const radius = footRadius(y);

    return body > 0 || (radius > 0 && (x - FOOT_CENTER) ** 2 + z * z < radius * radius) ? 1 : 0;
};

const cell = BOX.size / CELLS;
const nx = CELLS;
const ny = CELLS;
const nz = DEPTH_CELLS;
const zMin = -(DEPTH_CELLS * cell) / 2;
const grid = new Float32Array(nx * ny * nz);
const at = (x, y, z) => z * ny * nx + y * nx + x;

for (let z = 0; z < nz; z += 1) {
    for (let y = 0; y < ny; y += 1) {
        for (let x = 0; x < nx; x += 1) {
            let filled = 0;

            for (let part = 0; part < 27; part += 1) {
                const [a, b, c] = [part % 3, Math.floor(part / 3) % 3, Math.floor(part / 9)].map(value => (value - 1) / 3);

                filled += solid(BOX.x + (x + a) * cell, BOX.y - 20 + (y + b) * cell, zMin + (z + c) * cell);
            }

            grid[at(x, y, z)] = filled / 27;
        }
    }
}

const KERNEL = Array.from({ length: 9 }, (_, i) => Math.exp(-((i - 4) ** 2) / (2 * BLUR * BLUR)));
const KERNEL_SUM = KERNEL.reduce((sum, value) => sum + value, 0);

for (const stride of [1, nx, nx * ny]) {
    const from = Float32Array.from(grid);

    for (let i = 0; i < grid.length; i += 1) {
        grid[i] = KERNEL.reduce((sum, weight, k) => sum + weight * (from[i + (k - 4) * stride] ?? 0), 0) / KERNEL_SUM;
    }
}

for (let i = 0; i < grid.length; i += 1) {
    grid[i] -= LEVEL;
}

const vertexOf = new Int32Array(nx * ny * nz).fill(-1);
const points = [];

for (let z = 0; z < nz - 1; z += 1) {
    for (let y = 0; y < ny - 1; y += 1) {
        for (let x = 0; x < nx - 1; x += 1) {
            let count = 0;
            const sum = [0, 0, 0];
            const corner = (c, axis) => (c >> axis) & 1;
            const value = c => grid[at(x + corner(c, 0), y + corner(c, 1), z + corner(c, 2))];

            for (let a = 0; a < 8; a += 1) {
                for (let axis = 0; axis < 3; axis += 1) {
                    const b = a | (1 << axis);

                    if (b !== a && value(a) > 0 !== value(b) > 0) {
                        const t = value(a) / (value(a) - value(b));

                        for (let k = 0; k < 3; k += 1) {
                            sum[k] += corner(a, k) + (k === axis ? t : 0);
                        }

                        count += 1;
                    }
                }
            }

            if (count > 0) {
                vertexOf[at(x, y, z)] = points.length;
                points.push([
                    BOX.x + (x + sum[0] / count) * cell,
                    BOX.y - 20 + (y + sum[1] / count) * cell,
                    zMin + (z + sum[2] / count) * cell
                ]);
            }
        }
    }
}

const indices = [];
const quad = (a, b, c, d, flip) => indices.push(...(flip ? [a, c, b, b, c, d] : [a, b, c, b, d, c]));

for (let z = 1; z < nz - 1; z += 1) {
    for (let y = 1; y < ny - 1; y += 1) {
        for (let x = 1; x < nx - 1; x += 1) {
            const here = grid[at(x, y, z)] > 0;

            if (here !== grid[at(x + 1, y, z)] > 0) {
                quad(vertexOf[at(x, y - 1, z - 1)], vertexOf[at(x, y, z - 1)], vertexOf[at(x, y - 1, z)], vertexOf[at(x, y, z)], here);
            }

            if (here !== grid[at(x, y + 1, z)] > 0) {
                quad(vertexOf[at(x - 1, y, z - 1)], vertexOf[at(x, y, z - 1)], vertexOf[at(x - 1, y, z)], vertexOf[at(x, y, z)], !here);
            }

            if (here !== grid[at(x, y, z + 1)] > 0) {
                quad(vertexOf[at(x - 1, y - 1, z)], vertexOf[at(x, y - 1, z)], vertexOf[at(x - 1, y, z)], vertexOf[at(x, y, z)], here);
            }
        }
    }
}

const neighbours = points.map(() => new Set());

for (let i = 0; i < indices.length; i += 3) {
    const [a, b, c] = indices.slice(i, i + 3);

    neighbours[a].add(b).add(c);
    neighbours[b].add(a).add(c);
    neighbours[c].add(a).add(b);
}

const relax = (values, weight) =>
    values.map((value, i) => {
        const near = [...neighbours[i]];

        return value.map((own, k) => own + weight * (near.reduce((sum, j) => sum + values[j][k], 0) / near.length - own));
    });

let shape = points;

for (let pass = 0; pass < SMOOTH_PASSES; pass += 1) {
    shape = relax(relax(shape, 0.55), -0.57);
}

let slopes = points.map(() => [0, 0, 0]);

for (let i = 0; i < indices.length; i += 3) {
    const [a, b, c] = indices.slice(i, i + 3).map(index => shape[index]);
    const u = b.map((value, k) => value - a[k]);
    const v = c.map((value, k) => value - a[k]);
    const cross = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];

    for (const index of indices.slice(i, i + 3)) {
        slopes[index] = slopes[index].map((value, k) => value + cross[k]);
    }
}

const unit = value => {
    const length = Math.hypot(...value) || 1;

    return value.map(part => part / length);
};

for (let pass = 0; pass < 6; pass += 1) {
    slopes = relax(slopes.map(unit), 0.6);
}

slopes = slopes.map(unit);

const filledAt = (x, y, z) => {
    const [a, b, c] = [(x - BOX.x) / cell, (y - BOX.y + 20) / cell, (z - zMin) / cell].map(Math.round);

    return a < 0 || b < 0 || c < 0 || a >= nx || b >= ny || c >= nz ? 0 : Number(grid[at(a, b, c)] > 0);
};
const sign = Math.sign(shape.reduce((sum, [x, y, z], i) => sum + filledAt(x - slopes[i][0] * 12, y - slopes[i][1] * 12, z - slopes[i][2] * 12) - 0.5, 0));
const positions = new Int16Array(points.length * 3);
const normals = new Int16Array(points.length * 4);

shape.forEach(([x, y, z], i) => {
    const n = slopes[i].map(value => value * sign);
    let open = 0;

    for (let k = 1; k <= 8; k += 1) {
        open += 1 - filledAt(x + n[0] * (6 + k * 9), y + n[1] * (6 + k * 9), z + n[2] * (6 + k * 9));
    }

    positions.set([((x - 511) / UNIT) * 16000, ((612 - y) / UNIT) * 16000, (z / UNIT) * 16000].map(Math.round), i * 3);
    normals.set([n[0], -n[1], n[2], open / 8].map(value => Math.round((value * 1023)) * 32), i * 4);
});

if (sign > 0) {
    for (let i = 0; i < indices.length; i += 3) {
        [indices[i + 1], indices[i + 2]] = [indices[i + 2], indices[i + 1]];
    }
}

const header = Uint32Array.of(points.length, indices.length);

await writeFile(
    process.argv[2] ?? new URL('../public/stage/lamp.bin', import.meta.url),
    gzipSync(Buffer.concat([header, positions.length % 2 ? Int16Array.of(...positions, 0) : positions, normals, Uint16Array.from(indices)].map(a => Buffer.from(a.buffer))), { level: 9 })
);
console.log(points.length, 'vertices', indices.length / 3, 'triangles');
