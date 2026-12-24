import { createCn } from 'cn/config';

export const cn = createCn({
    extend: {
        theme: {
            spacing: ['xxs', 'xs', 'sm', 'md', 'lg', 'xl', '2xl', '3xl', '4xl', '5xl', '6xl', '7xl', '8xl'],
            radius: ['xxs'],
            text: ['xxxs', 'xxs', '4_5xl']
        },
        classGroups: {
            'border-w': [{ border: ['hairline'] }],
            'border-w-t': [{ 'border-t': ['hairline'] }],
            'border-w-b': [{ 'border-b': ['hairline'] }],
            'border-w-y': [{ 'border-y': ['hairline'] }],
            h: [{ h: ['hairline'] }],
            w: [{ w: ['hairline'] }]
        }
    }
});
