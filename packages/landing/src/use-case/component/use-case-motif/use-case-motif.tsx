import { UseCaseMotifEnum } from '../../enum/use-case-motif.enum';

import type { ReactNode } from 'react';

interface Props {
    readonly motif: UseCaseMotifEnum;
}

const MOTIF_SHAPES: Record<UseCaseMotifEnum, ReactNode> = {
    [UseCaseMotifEnum.LEDGER]: (
        <>
            <path d="M62 34h104v164l-13-9-13 9-13-9-13 9-13-9-13 9-13-9-13 9z" />
            <path d="M84 72h60M84 98h60M84 124h38" opacity="0.6" />
            <circle cx="176" cy="170" r="30" />
            <circle cx="176" cy="170" opacity="0.5" r="20" />
        </>
    ),
    [UseCaseMotifEnum.RINGS]: (
        <>
            <circle cx="96" cy="118" r="58" />
            <circle cx="146" cy="118" r="58" />
            <path d="M121 70a58 58 0 0 1 0 96" opacity="0.55" strokeDasharray="4 8" />
        </>
    ),
    [UseCaseMotifEnum.HOUSE]: (
        <>
            <path d="M40 112 120 44l80 68" />
            <path d="M62 96v104h116V96" />
            <path d="M98 200v-46h44v46" opacity="0.6" />
            <rect height="30" opacity="0.5" rx="6" width="26" x="148" y="120" />
        </>
    ),
    [UseCaseMotifEnum.BRIEFCASE]: (
        <>
            <rect height="96" rx="16" width="152" x="44" y="84" />
            <path d="M94 84V66a10 10 0 0 1 10-10h32a10 10 0 0 1 10 10v18M44 124h152" />
            <path d="M60 214v-16M88 214v-34M116 214v-10M144 214v-40M172 214v-22" opacity="0.6" />
        </>
    ),
    [UseCaseMotifEnum.GLOBE]: (
        <>
            <circle cx="120" cy="120" r="76" />
            <ellipse cx="120" cy="120" opacity="0.6" rx="34" ry="76" />
            <path d="M44 120h152M58 82h124M58 158h124" opacity="0.45" />
            <path d="M182 46c22 12 34 32 36 56m0 0 10-14m-10 14-14-8" />
        </>
    ),
    [UseCaseMotifEnum.CHART]: (
        <>
            <path d="M36 196h172M36 196V40" opacity="0.5" />
            <path d="m48 170 36-30 30 18 40-56 44-26" />
            <path d="M84 120v40M114 132v40M154 78v48M198 52v44" opacity="0.55" strokeDasharray="3 7" />
        </>
    ),
    [UseCaseMotifEnum.SUITCASE]: (
        <>
            <rect height="104" rx="16" width="116" x="62" y="110" />
            <path d="M100 110V92a8 8 0 0 1 8-8h24a8 8 0 0 1 8 8v18M92 110v104M148 110v104" />
            <path d="M28 96C64 30 156 18 214 52" opacity="0.55" strokeDasharray="6 9" />
        </>
    ),
    [UseCaseMotifEnum.SHIELD]: (
        <>
            <path d="M120 30 192 58v54c0 50-30 86-72 100-42-14-72-50-72-100V58z" />
            <circle cx="120" cy="110" r="16" />
            <path d="M120 126v30" />
            <path d="M120 54 170 74v38c0 36-20 62-50 74" opacity="0.4" />
        </>
    ),
    [UseCaseMotifEnum.CALENDAR]: (
        <>
            <rect height="150" rx="18" width="168" x="36" y="54" />
            <path d="M36 92h168M80 40v28M160 40v28" />
            <path d="M68 124h16M112 124h16M156 124h16M68 160h16M156 160h16" opacity="0.55" />
            <circle cx="120" cy="160" r="18" />
        </>
    ),
    [UseCaseMotifEnum.RETURN]: (
        <>
            <circle cx="120" cy="120" opacity="0.4" r="74" />
            <path d="M120 46a74 74 0 0 1 64 111" />
            <path d="m196 146-12 11-14-7" />
            <path d="M92 120h56M92 120l16-14M92 120l16 14" opacity="0.7" />
        </>
    ),
    [UseCaseMotifEnum.ORBIT]: (
        <>
            <circle cx="120" cy="120" r="82" opacity="0.45" />
            <circle cx="120" cy="120" r="52" />
            <circle cx="120" cy="38" r="9" />
            <circle cx="192" cy="160" r="9" />
            <circle cx="50" cy="160" r="9" />
            <circle cx="120" cy="120" r="14" />
        </>
    )
};

export const UseCaseMotif = ({ motif }: Props) => <g>{MOTIF_SHAPES[motif]}</g>;
