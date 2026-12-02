# Design files

The Doorway brand and design system (D89 to D95). Everything here, and every picture the apps show, is listed with where it came from and whether it must be replaced before launch.

## From the client

| File | What it is |
| --- | --- |
| `doorway-mockups.png` | The mockup sheet sent with the design brief (2 Dec 2026): palette, type, five screens. The reference for the restyle; not shipped. |
| `doorway-logo.png` | The wordmark with the tagline "Your journey, connected." The in-app wordmark is cut from it. |

## Made for this pass

| File | What it is | Before launch |
| --- | --- | --- |
| `doorway-mark.svg` | The mark (connection loop and pin on Midnight Navy), **redrawn as a vector** from the mockup's app icon, which is only about 130 pixels. Flat colours. | Replace with the designer's master file. |
| `icon-square.svg`, `icon-adaptive.svg` | The mark on a full Navy square, at two sizes, for the app icons. | Regenerate from the master mark. |

## In the apps

| File | Source | Before launch |
| --- | --- | --- |
| `apps/*/assets/icon.png`, `adaptive-icon.png` (1024 px) | Rendered from `icon-square.svg` and `icon-adaptive.svg` | Replace with the designer's icons. |
| `apps/*/assets/splash-icon.png` | Rendered from `doorway-mark.svg` (rounded tile) on a white splash | Replace with the designer's file. |
| `packages/ui/assets/mark.png` | Rendered from `doorway-mark.svg` | Replace with the designer's file. |
| `packages/ui/assets/wordmark.png` | Cut from `doorway-logo.png`, white made transparent | Replace with the designer's vector wordmark. |
| `packages/ui/assets/placeholder-hero.jpg` | **Placeholder:** a low-resolution crop of the mountain road photograph on the mockup sheet. Shown at the top of Home. | **Replace** with a licensed photograph (ideally of the Haldwani–Delhi route). |
| `packages/ui/assets/placeholder-car.jpg`, `placeholder-van.jpg` | **Placeholders:** low-resolution crops of the two vehicles on the mockup sheet. Shown as "a car" on ride cards; never a driver's own car. | **Replace** with licensed vehicle pictures, or drop them. |

The dashboard draws the mark inline (`apps/admin/components/route-mark.tsx`), from the same paths as `doorway-mark.svg`.

## Making the icons again

The PNGs were rendered from the SVGs above in headless Chrome at 1024 × 1024 (the splash and `mark.png` from `doorway-mark.svg`, with its corners made transparent), then scaled down. To change the mark, edit the SVG and render it again the same way; there is no script for it, because the designer's files will replace it.
