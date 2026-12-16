import { ImageResponse } from 'next/og';

import { OgCard } from '../component/og-card/og-card';
import { OG_IMAGE_SIZE } from '../constant/og-image.constant';

import type { ComponentProps } from 'react';

export const createLabeledOgImage = (card: ComponentProps<typeof OgCard>): ImageResponse =>
    new ImageResponse(<OgCard {...card} />, OG_IMAGE_SIZE);
