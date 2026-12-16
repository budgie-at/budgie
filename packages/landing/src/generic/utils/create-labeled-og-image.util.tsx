import { ImageResponse } from 'next/og';

import { OgCard } from '../component/og-card/og-card';
import { OG_IMAGE_SIZE } from '../constant/og-image.constant';

import { fitText } from './fit-text.util';

const MAX_OG_TAGLINE_CHARS = 140;

export const createLabeledOgImage = (label: string, title: string, description: string, plate?: string): ImageResponse =>
    new ImageResponse(
        <OgCard label={label} plate={plate} tagline={fitText(description, MAX_OG_TAGLINE_CHARS)} title={title} />,
        OG_IMAGE_SIZE
    );
