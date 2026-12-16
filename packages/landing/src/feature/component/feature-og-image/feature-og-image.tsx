/* oxlint-disable lingui/no-unlocalized-strings */
import { createLabeledOgImage } from '../../../generic/utils/create-labeled-og-image.util';

import type { ImageResponse } from 'next/og';

const FEATURE_LABEL = 'Feature';

export const createFeatureOgImage = (title: string, tagline: string, tags: readonly string[], plate?: string): ImageResponse =>
    createLabeledOgImage({ label: FEATURE_LABEL, plate, tagline, tags, title });
