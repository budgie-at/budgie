# Landing Package (Next.js)

Marketing website built with Next.js 16, React 19, Tailwind CSS 4, and Lingui 6.5. Supports 5 locales with SSG-first rendering and small client islands for runtime interactions.

## Commands

```bash
bun run start                    # Development server (next dev)
bun run build                    # Production build
bun run i18n:sync                # Extract & compile i18n translations
bun run media:manifest           # Rescan public/media and regenerate the committed media manifest
bun run media:og                 # Regenerate the dark OG device plates in public/og-plate from public/media
bun run media:check              # Verify manifest freshness, OG plate coverage, asset budgets and <AppShot> usages
bun run ts                       # Native TypeScript 7 check
bun run lint                     # Oxlint (incl. local `lint-rules/` plugin)
```

## Structure

```
src/
├── app/
│   └── [lang]/               # Locale-based routing
│       ├── layout.tsx        # Root layout with providers
│       ├── page.tsx          # Main landing page
│       ├── blog/             # Blog routes
│       │   ├── page.tsx
│       │   └── <slug>/page.tsx
│       └── legal/            # Legal TSX pages
├── components/               # Page sections
│   ├── hero-section/
│   ├── features-section/
│   └── ...
├── i18n/                     # i18n configuration
│   ├── app-router-i18n.ts    # Server-side setup
│   ├── init-lingui.ts        # RSC initialization
│   ├── lingui-client.provider.tsx
│   └── locales/              # Translation files
└── ui/                       # Base UI components
    ├── button.tsx
    ├── card.tsx
    └── ...
```

## Load on demand

Before starting any of the work areas below, read the corresponding doc first.

| When working on…                                                                                                                       | Read first                      |
| -------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------- |
| Blog articles, feature pages, pillar hubs, legal pages, sitemap entries, `generateMetadata`, JSON-LD helpers, anything SEO-related     | `docs/seo-pages.md`             |
| `<Trans>` / `t` / `msg`, `generateMetadata` i18n strings, catalog `.po`/`.ts` files, RSC i18n setup, dispatching translation subagents | `docs/lingui-rsc.md`            |
| `FeatureStory` page copy, callout `y`/`x` anchors, i18n sync/rebase for a story PR, locale QA before merging a story page              | `docs/feature-story-i18n-qa.md` |
| IndexNow key file, GSC/Bing sitemap submission, release URL submission,       API/root `.txt` proxy bypass rules                       | `docs/indexnow.md`              |
| Product screenshots, `public/media/**`, `<AppShot>`, the generated media manifest, `media:manifest`/`media:check`                      | `tests/app-tests/readme.md`     |

---

## React 19 Rules

1. **No manual memoization** - Never use `useCallback`, `useMemo`, `React.memo` (React 19 Compiler handles this)
2. **No displayName** - Never use `Component.displayName`
3. **No forwardRef** - React 19 handles ref forwarding natively. Accept `ref` as a regular prop:

    ```typescript
    // Good - React 19 native ref
    interface Props {
        ref?: React.Ref<HTMLButtonElement>;
    }
    export const Button = ({ ref, ...props }: Props) => { ... };

    // Bad - forwardRef (currently in codebase, should be migrated)
    export const Button = forwardRef<HTMLButtonElement, Props>((props, ref) => { ... });
    ```

## Routing

### Locale-Based Routes

All routes are under `[lang]/` for i18n support:

```
app/
└── [lang]/
    ├── page.tsx              # / → /en, /uk, /fr, etc.
    ├── blog/page.tsx         # /blog
    ├── blog/<slug>/page.tsx  # /blog/article-slug
    └── legal/layout.tsx      # Legal pages wrapper
```

SEO pages use explicit static route folders. Do not add `blog/[slug]/page.tsx`, `features/[slug]/page.tsx`, or legal MDX routes for static SEO content. Each route owns its readable JSX body in its `page.tsx`.

### Static Params

Generate static params from Lingui config:

```typescript
export const generateStaticParams = () => locales.map(lang => ({ lang }));
```

### Metadata

Use `generateMetadata` with i18n:

```typescript
export const generateMetadata = async ({ params }: Props): Promise<Metadata> => {
    const { lang } = await params;
    const t = await getTranslation(lang);

    return {
        title: t`Budgie - Expense Tracker`,
        description: t`Track your expenses offline`
    };
};
```

### SEO Page Architecture

Static SEO pages are one file per route. Visible page copy, FAQ copy, hero bullet copy, and rendered body content must be inline readable JSX composition in the route page, not hidden in registries, keyed maps, dispatcher prop bags, or slug-based shells. Composition shells may provide chrome, but they must not branch by slug or choose page content from a registry.

Registries are metadata and enumeration sources only. Listing pages, sitemap generation, related links, and metadata helpers may import registry/index aggregators, but registries must not own visible body copy. For SEO page families whose metadata is currently centralized, move metadata into page-owned sibling sidecars such as `metadata.ts`; those sidecars use `msg` descriptors and dates, and registries/index aggregators import those sidecars instead of owning page metadata themselves.

Route pages import their own sibling `metadata.ts` directly and pass that object through metadata helpers, JSON-LD components, and related-link helpers. Do not call `getFeatureBySlug(SLUG)`, `ARTICLE_REGISTRY.find(...)`, or add a defensive null branch inside explicit SEO routes; the folder itself is the route contract. Sitemap and listing pages import metadata indexes built from route sidecars, not slug lookup registries that own entries inline. IndexNow URL generation derives from the sitemap so there is one source of truth for indexable URLs.

FAQ/JSON-LD should be generated from JSX children where possible so visible FAQ content and schema share one page-local source. Legal pages should be plain Next.js TSX pages in the same explicit JSX style and remain `noindex, follow` unless code changes the source of truth.

Page JSON-LD uses explicit JSX composition in the page body where practical. Write breadcrumb schema as compound children, for example `<FeaturePageBreadcrumbsJsonLd><FeaturePageBreadcrumbsJsonLd.Item ... /></FeaturePageBreadcrumbsJsonLd>`, and the page schema as a dedicated JSX component such as `<FeaturePageWebPageJsonLd ... />`. Do not recreate `buildFeaturePageJsonLd`- or `buildPillarHubJsonLd`-style object builders in route pages or shells when a typed schema component can express the same contract.

Static pages and metadata should remain SSG-safe by default. Do not read request headers, cookies, host, or other runtime context unless the page explicitly needs dynamic request behavior and declares the matching Next.js caching/dynamic behavior.

## i18n (Lingui)

Read `docs/lingui-rsc.md` before changing Lingui, metadata strings, catalogs, or RSC i18n setup.

### Server Components

Use server-only i18n setup:

```typescript
// In RSC
import { getI18nInstance } from '../i18n/app-router-i18n';
import { setI18n } from '@lingui/react/server';

export const MyServerComponent = async ({ params }: Props) => {
    const { lang } = await params;
    const i18n = getI18nInstance(lang);
    setI18n(i18n);

    return <Trans>Hello World</Trans>;
};
```

Every page render calls `initLingui(lang)` before returning JSX unless a full-page shell owns the entire render and calls it internally. `generateMetadata` runs outside the render tree, so it uses `getI18nInstance(lang)` and resolves page-owned metadata sidecar descriptors at the helper call site.

JSX text uses `<Trans>`. String props, OG image text, JSON-LD labels, and other non-JSX string literals use `t(i18n)`. Do not write ``i18n._(msg`Home`)`` inside page render code when `` t(i18n)`Home` `` is available. Page-owned metadata sidecars store descriptors with `msg`; resolve those descriptors with `i18n._(entry.title)`/`i18n._(entry.metaTitle)`, not at module scope.

### Client Components

Wrap with `LinguiClientProvider`:

```typescript
// In layout.tsx
<LinguiClientProvider initialLocale={lang} initialMessages={clientMessages[lang]}>
    {children}
</LinguiClientProvider>
```

`clientMessages` is the generated client subset of the catalog, never `allMessages` — see `docs/lingui-rsc.md` section 5.

### Supported Locales

| Code | Language         | Voice                                |
| ---- | ---------------- | ------------------------------------ |
| `en` | English (source) | Plain, direct                        |
| `uk` | Ukrainian        | Natural and idiomatic, never literal |
| `fr` | French           | Formal `vous` (vouvoiement)          |
| `de` | German           | Informal `du`                        |
| `es` | Spanish          | Informal `tú`                        |

### After Changes

```bash
bun run i18n:sync
```

## Styling (Tailwind CSS 4 + CVA)

### CVA Pattern

Use `class-variance-authority` for component variants:

```typescript
import { cva } from 'class-variance-authority';

const buttonVariants = cva('inline-flex items-center justify-center rounded-md font-medium transition-colors', {
    variants: {
        variant: {
            default: 'bg-primary text-primary-foreground hover:bg-primary/90',
            destructive: 'bg-destructive text-destructive-foreground hover:bg-destructive/90',
            outline: 'border border-input bg-background hover:bg-accent',
            secondary: 'bg-secondary text-secondary-foreground hover:bg-secondary/80',
            ghost: 'hover:bg-accent hover:text-accent-foreground',
            link: 'text-primary underline-offset-4 hover:underline'
        },
        size: {
            default: 'h-10 px-4 py-2',
            sm: 'h-9 rounded-md px-3',
            lg: 'h-11 rounded-md px-8',
            icon: 'h-10 w-10'
        }
    },
    defaultVariants: {
        variant: 'default',
        size: 'default'
    }
});
```

### Utility Function

Use `cn()` from the `cn` package for conditional classes:

```typescript
import { cn } from 'cn';

className={cn('base-classes', isActive && 'active-classes', className)}
```

### Design Tokens

Semantic color tokens in CSS variables:

- `--primary`, `--primary-foreground`
- `--secondary`, `--secondary-foreground`
- `--destructive`, `--destructive-foreground`
- `--accent`, `--accent-foreground`
- `--muted`, `--muted-foreground`
- `--background`, `--foreground`
- `--border`, `--input`, `--ring`

## Component Patterns

### Section Components

Landing page sections follow this pattern:

```typescript
// components/hero-section/hero-section.tsx
export const HeroSection = () => {
    return (
        <section className="py-20 lg:py-32">
            <div className="container">
                {/* Section content */}
            </div>
        </section>
    );
};
```

### UI Components

Base components in `/ui/` use Radix UI primitives:

```typescript
// ui/button.tsx
import { Slot } from '@radix-ui/react-slot';

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
    variant?: 'default' | 'destructive' | 'outline' | 'secondary' | 'ghost' | 'link';
    size?: 'default' | 'sm' | 'lg' | 'icon';
    asChild?: boolean;
}
```

### Animation

Motion is plain CSS, with no animation library. The one exception is the home page story (`src/stage`), which draws its 3D stage with Three.js:

- Transitions and keyframes use the motion tokens in `styles/globals.css`: `--ease-out`, `--ease-in-out`, `--dur-fast`, `--dur-base`, `--dur-slow`.
- Activation on scroll uses a passive scroll and resize listener resolving the active step and focused callout from the pinned panel offset via `getBoundingClientRect` in `feature-story-stage.tsx`, and `IntersectionObserver` in `categorize-demo-player.tsx`, both in small client islands.
- Where supported, scroll-linked effects use CSS scroll-driven timelines inside `@supports (animation-timeline: view())`.
- Every animation has a `prefers-reduced-motion: reduce` fallback (an opacity-only transition or no motion).

### Home story (`src/stage`)

The copy is server-rendered HTML in `home-story.tsx`, so it works with no JavaScript. `story-stage.tsx` is the only client island, and it imports Three.js dynamically.

- **Native scroll only.** The page scrolls normally. CSS scroll timelines move the copy, and the canvas reads `window.scrollY` once per frame. Never hijack, smooth or block scrolling.
- **Never clip only sideways around something sticky.** In iOS Safari a sticky element trembles by 1–2px while pinned when an ancestor has `overflow-x: clip` and also a `z-index` or anything else that makes a stacking context. That shook all the story copy. Use `overflow: clip`, as `.story-scene` does, and never bring back a blanket `section { overflow-x: clip }`: clip only the element that sticks out.
- **One canvas, one coin mesh.** A scene is a row in `STAGE_SHOTS` (camera, light, palette) plus a coin formation in `build-formations.util.ts`, both indexed by `StageSceneEnum`. The vertex shader morphs between the two nearest formations.
- **Nothing appears or disappears inside the view.** An object that leaves goes past the edge that `aimCamera` measures for the current screen, never a fixed distance.
- **Frame budget: 8.3 ms** (120 fps) at 390×844@2. No allocations in per-coin work, no post-processing and no second canvas. `run-story.util.ts` lowers the pixel ratio when frames run long.
- **The page can stay mounted while hidden.** Next keeps the previous route in the DOM, so never find the story with a bare `document.querySelector`, and never key a style of another page on `html:has(.story)`. `wakeStory` starts on every visit and its abort signal frees everything.
- **Scroll ranges follow the scene heights.** The story is 1088lvh tall. When a scene height changes in `styles/story.css`, move the `scroll(root)` ranges of the header store buttons and the pause button with it. `.story-after` slides 45lvh over the story, and `run-story.util.ts` stops drawing at the same point.
- **The picture runs behind Safari's bars.** On iOS 26 the canvas reaches `--over` (80px) past the window at both ends, and `moment.bleed` keeps the camera framed to the window. Three rules keep it visible: a sticky element needs a parent with its own layer (`will-change: opacity`), or WebKit clips it at the window; everything sticky that touches a window edge is `visibility: hidden` with visible children that have layers of their own, or Safari paints the bar in one flat colour for the rest of the visit; and the page background is the tint Safari lays over the picture, so it stays the story's ink. That is why the header paints its background on `::before`. Check any change here in Safari on an iPhone simulator, other browsers show nothing. At scroll 0 Safari shows only the page background behind the status bar, so `.site-header::after` fades that colour into the picture.
- **Stills are the fallback.** `public/stage/*.avif` show until the stage is live, and stay with no WebGL, no JavaScript or Reduce Motion. They are captures of the resting scenes, `-wide` at 1280×800 and `-tall` at 390×760. Capture them again when a resting scene changes.
- `public/stage/lamp.bin` is the logo path inflated to a mesh: `bun scripts/stage-models.mjs`. `public/stage/land.bin` is a 256×128 land mask, one bit per cell, from Natural Earth 1:110m (public domain).

## Middleware

Locale detection and redirection:

```typescript
// middleware.ts
import Negotiator from 'negotiator';

export const middleware = (request: NextRequest) => {
    const pathname = request.nextUrl.pathname;

    // Check if locale is missing
    const pathnameIsMissingLocale = locales.every(locale => !pathname.startsWith(`/${locale}/`) && pathname !== `/${locale}`);

    if (pathnameIsMissingLocale) {
        const locale = getLocale(request);
        return NextResponse.redirect(new URL(`/${locale}${pathname}`, request.url));
    }
};
```

## Theme Support

### ThemeProvider

Uses `next-themes` for dark mode:

```typescript
<ThemeProvider
    attribute="class"
    defaultTheme="system"
    enableSystem
    disableTransitionOnChange
>
    {children}
</ThemeProvider>
```

### Theme Toggle

```typescript
import { useTheme } from 'next-themes';

const { theme, setTheme } = useTheme();
```

## Claims

Page copy is a promise to the reader, so every claim is checked before it ships.

- Verify every product claim added or changed in app code, and cite it as `packages/<name>/path:line` in the PR description. Never put the citation on the page.
- No invented statistics, counts, percentages or benchmarks. Use a number only when code, a measurement or a dated public source backs it.
- No absolute competitor claims ("the only", "no other app") without a dated source in the PR description.
- Describe user outcomes, never implementation. Copy says what the person gets, not how it is built.
- Budgie is "source-available" (O'Saasy licence), never "open source".
- Never claim Revolut or Coinbase sync. No sync service exists for them. Wise syncs only through Enable Banking, so name that path.

### Banned terms in page copy

These never appear in headings, body, alt text, metadata, JSON-LD or `.po` strings:

- Vendor, library and framework names: CoinGecko, exchangerate-api, SQLCipher, llama.cpp, Whisper, ONNX, Plaid, HMAC, Next.js, React Native.
- Schema and API words: endpoint, schema, parser, field names such as `corr_iban`, soft-delete, legs, double-entry, credit/debit entries.
- Implementation words: keychain, encryption key in headings, background queue, repo paths.

Bank and currency names that name what the user connects or tracks are fine. Run a case-insensitive grep over the changed page and its five locale catalogs for the terms above before opening the PR.

## SEO

### Metadata in Layout

```typescript
export const generateMetadata = async ({ params }: Props): Promise<Metadata> => {
    const { lang } = await params;
    const t = await getTranslation(lang);

    return {
        title: {
            default: t`Budgie - Expense Tracker`,
            template: `%s | Budgie`
        },
        description: t`Track your expenses offline with Budgie`,
        openGraph: {
            title: t`Budgie - Expense Tracker`,
            description: t`Track your expenses offline`,
            locale: lang
        }
    };
};
```

### Structured Data

Add JSON-LD for rich snippets where appropriate.

### No implementation details in user-facing copy

Never name libraries, runtimes, model names, database engines, encryption libraries, frameworks, file formats, or vendor SDKs in anything a visitor can read. Naming an implementation binds the product to it. Examples of banned terms: llama.cpp, whisper.cpp, ONNX, GGUF, Qwen, nomic, SQLCipher, SQLite, Drizzle, Expo, React Native, Hermes, Metal, AES, Lingui.

Describe the outcome for the user instead: what they get, not what ships it. Verify the outcome against `packages/app` and cite that code in the PR description, never on the page.

Applies to pages, metadata sidecars, FAQ copy, JSON-LD, blog articles, and OG text. Brand names of banks and exchanges the user connects to, and OS names, are product facts and stay.

## Platform & SEO Invariants

**Viewport theme colors.** `export const viewport` in `src/app/[lang]/layout.tsx` keeps dual `themeColor` (light `#ffffff`, dark `#09090b`) plus `viewportFit: 'cover'`, and the manifest `theme_color` must match the light page background. Safari/WebKit paints the rubber-band overscroll and browser chrome from manifest `theme_color` / meta theme-color when the meta tag is missing — never reintroduce a decorative color there.

**Locale redirect matcher.** The matcher in `src/proxy.ts` excludes asset paths with the generic `.*\.\w+$` alternative. Do not add per-extension entries when new asset types appear. Every locale redirect response sets `Vary: Accept-Language` — without it, CDNs can cache a 301 for one locale and serve it to everyone.

**Security header baseline.** Set in `next.config.ts`: `nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, HSTS `max-age=63072000; includeSubDomains` (no preload), `Permissions-Policy` denying camera/microphone/geolocation/payment, and `X-Permitted-Cross-Domain-Policies: none`. Preserve all of it when editing config.

**OG image coverage.** Every `page.tsx` SEO route (feature page, blog article, hub) must have a sibling `opengraph-image.tsx` using the shared builders (`createFeatureOgRoute` / `createBlogOgImage`), which both render the one shared `OgCard` composition. App icons are generated via `src/app/icon.tsx` + `src/app/apple-icon.tsx`; never commit binary icon variants next to them.

**OG product imagery.** `OgCard` composites a locale-matched dark device plate resolved by `resolveOgPlate(mediaSlug, lang)` and degrades to the text-only card when the slug has no capture. The media slug is a page-local literal in the `opengraph-image.tsx`, never a registry field. Plates live in `public/og-plate/<media-slug>/<locale>.jpg` and are generated from `public/media` by `bun run media:og`, because satori decodes only PNG/JPEG/GIF/SVG and rejects the WebP and AVIF stills. Re-run `bun run media:og` after any capture change; `bun run media:check` fails on a missing plate, an orphaned plate, or a stale one, by comparing the committed `public/og-plate/fingerprint.json` against a fresh hash of every source capture.

**Metadata char budgets.** Titles fit 60 chars including the ` | Budgie` template suffix; descriptions fit 160 chars. The `fitText` util (`src/generic/utils/fit-text.util.ts`) is applied inside the metadata builders, so page copy in sidecars may be longer — the builder clamps. Page-author details: `docs/seo-pages.md`.

**IndexNow is automated.** `.github/workflows/landing-indexnow.yml` submits sitemap URLs to `https://budgie.at/api/indexnow` (Bearer `ADMIN_SECRET`) after a 5-minute deploy wait, with 3 retries. Manual submission is only for emergency re-crawl requests.

**Next.js 16 caching flags.** `cacheComponents` and `partialPrefetching` are enabled top-level in `next.config.ts`, alongside `reactCompiler`. Metadata and route code must stay SSG-safe; if a page truly needs request-time IO, use `await connection()` per the Next 16 cacheComponents rules.

## SOTA Bar — Next.js 16+ / React 19+

**Server components are async functions.** A page is `export default async function Page(props)`. No HOF page builders, no service classes wrapping single helpers.

**Composition over configuration.** Prefer compound components, `children`/slots, and explicit JSX composition over giant prop bags.

**Plain functions over class wrappers.** Default to `export function` for pure helpers. Classes only when grouping genuinely stateful operations.

**No `.map()` for rendering fixed JSX arrays.** Extract a component and write explicit instances. `.map()` only for: (1) reusable template components receiving variable-length data via props, (2) data transformations (not JSX), (3) truly dynamic data filtered/computed at runtime.

## Blog Article Pattern

Blog articles are static routes under `app/[lang]/blog/<slug>/page.tsx`. Each article is a server component composing generic blog components.

**No MDX.** Articles are pure TSX with `<Trans>` tags for all visible text. Lingui extracts strings to `.po` catalogs for translation.

**No dynamic routes.** Each article has its own `page.tsx` — no `[slug]` pattern. SEO routes stay SSG at build time. Runtime interactions live in client islands and must not depend on URL search params for fixed static routes.

**Composition pattern:**

```tsx
<main className="flex-1">
    <BlogPostingJsonLd ... />
    <BlogArticleHero article={ARTICLE_METADATA} locale={lang}>
        <BlogBreadcrumbs> ... </BlogBreadcrumbs>
        <h1><Trans>Article Title</Trans></h1>
        <BlogArticleMeta date="..." author="..." locale={lang} />
    </BlogArticleHero>
    <BlogArticleContent>
        <BlogArticleSection>
            <BlogArticleHeading><Trans>Section</Trans></BlogArticleHeading>
            <BlogArticleProse><Trans>Paragraph text...</Trans></BlogArticleProse>
        </BlogArticleSection>
    </BlogArticleContent>
    <BlogArticleCta locale={lang} />
</main>
```

**Article metadata:** each article owns a sibling `metadata.ts` sidecar. `src/blog/constant/article-registry.constant.ts` is only an aggregator for listing pages, sitemap, and blog previews; it imports article sidecars and must not own metadata entries inline. Article route pages import their own sidecar directly and never look themselves up in `ARTICLE_REGISTRY`.

**SEO pages can use `/* eslint-disable max-lines-per-function */`** at the top since article pages are content-heavy.

**i18n in articles:** `<Trans>` for all JSX content (headings, paragraphs, list items). `t(i18n)` only for string props (alt, title, placeholder, JSON-LD strings, metadata strings). Never thread `i18n` through props — server components use `setI18n` + React cache.

## Dependencies

| Package                    | Purpose          |
| -------------------------- | ---------------- |
| `next`                     | Framework        |
| `react`                    | UI Library       |
| `@lingui/*`                | i18n             |
| `@radix-ui/*`              | UI Primitives    |
| `tailwindcss`              | Styling          |
| `class-variance-authority` | CVA variants     |
| `next-themes`              | Dark mode        |
| `negotiator`               | Locale detection |

## Experimental Features

Enabled in `next.config.ts`:

```typescript
experimental: {
    reactCompiler: true,        // React 19 Compiler
    inlineCss: true,            // CSS inlining
    swcPlugins: [['@lingui/swc-plugin', {}]]  // Lingui SWC
}
```

## Known Issues

1. **forwardRef usage** - Some UI components use `forwardRef` which should be migrated to React 19 pattern
2. **ESLint disables in middleware** - Locale detection has some suppressions that should be cleaned up

## File Organization

- **One component per file** - Each in own folder: `component-name/component-name.tsx`
- **Sections in `/components/`** - Page sections organized by feature
- **Base UI in `/ui/`** - Reusable primitives
- **No barrel exports** - Direct imports only

<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
