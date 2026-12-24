import * as Atom from 'effect/reactivity/Atom';
import { Dimensions } from 'react-native';

const ACCESSIBILITY_FONT_SCALE = 1.6;

export const fontScaleAtom = Atom.make<number>(context => {
    const subscription = Dimensions.addEventListener('change', ({ window }) => {
        context.setSelf(window.fontScale);
    });

    context.addFinalizer(() => {
        subscription.remove();
    });

    return Dimensions.get('window').fontScale;
}).pipe(Atom.keepAlive);

export const isAccessibilityTextSizeAtom = Atom.map(fontScaleAtom, fontScale => fontScale >= ACCESSIBILITY_FONT_SCALE);
