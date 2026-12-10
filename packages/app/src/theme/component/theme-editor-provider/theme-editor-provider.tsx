import { applyPalettePatch, logAndContinue, resolveThemeColors, resolveThemeScales, rgbaToHex } from '@budgie/contracts';
import { useAtomSet, useAtomValue } from '@effect/atom-react/Hooks';
import { useLingui } from '@lingui/react/macro';
import * as Effect from 'effect/Effect';

import { isDefined } from '@rnw-community/shared';

import { appRuntime } from '../../../@generic/runtime/app.runtime';
import { toastOnFailure } from '../../../@generic/utils/toast-on-failure.util';
import { themeEditorDraftAtom } from '../../constant/theme-editor-draft-atom.constant';
import { ThemeEditorContext } from '../../context/theme-editor.context';
import { ThemeEditorCommitService } from '../../service/theme-editor-commit.service';

import type { ThemeEditorSourceInterface } from '../../interface/theme-editor-source.interface';
import type { ThemePalettePatchInterface } from '@budgie/contracts';
import type { ReactNode } from 'react';

interface Props {
    readonly source: ThemeEditorSourceInterface;
    readonly children: ReactNode;
}

export const ThemeEditorProvider = ({ source, children }: Props) => {
    const { t } = useLingui();
    const selectionKey = isDefined(source.customThemeId)
        ? `custom:${source.customThemeId}`
        : `preset:${source.basePresetKey}:${source.mode}`;
    const draftAtom = themeEditorDraftAtom(selectionKey);
    const draft = useAtomValue(draftAtom);
    const setDraft = useAtomSet(draftAtom);

    const palette = draft ?? source.palette;
    const colors = resolveThemeColors(palette);
    const variables = { ...colors, ...resolveThemeScales(palette.scales) };
    const swatches = [...new Set(Object.values(palette.roles).map(rgbaToHex))];

    const preview = (patch: ThemePalettePatchInterface) => {
        setDraft(current => applyPalettePatch(current ?? source.palette, patch));
    };

    const commit = (patch: ThemePalettePatchInterface) => {
        preview(patch);
        void appRuntime.runPromise(
            logAndContinue(
                Effect.flatMap(ThemeEditorCommitService, service => service.commit(patch, source.mode)).pipe(
                    Effect.tapError(() =>
                        Effect.sync(() => {
                            setDraft(null);
                        })
                    ),
                    toastOnFailure(t`Could not save theme`)
                )
            )
        );
    };

    const resetToBase = () => {
        void appRuntime.runPromise(
            logAndContinue(
                Effect.flatMap(ThemeEditorCommitService, service => service.resetToBase()).pipe(
                    Effect.tap(() =>
                        Effect.sync(() => {
                            setDraft(null);
                        })
                    ),
                    toastOnFailure(t`Could not reset theme`)
                )
            )
        );
    };

    const value = { source, palette, colors, variables, swatches, preview, commit, resetToBase };

    return <ThemeEditorContext value={value}>{children}</ThemeEditorContext>;
};
