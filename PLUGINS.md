# Sakun site — animation stack

All libraries load from jsDelivr in `index.html`. There is no build step.

| Library | Version | Licence | Used for |
|---|---|---|---|
| **GSAP** core | 3.15.1 | GSAP Standard "no charge" licence (free, commercial use OK) | Every tween and timeline |
| **ScrollTrigger** (GSAP plugin) | 3.15.1 | same | Pins the journey section and scrubs the whole ride to scroll; triggers section reveals |
| **SplitText** (GSAP plugin) | 3.15.1 | same (free since GSAP 3.13) | Hero headline word reveal; "Why Sakun" words light up as you scroll; footer headline |
| **DrawSVGPlugin** (GSAP plugin) | 3.15.1 | same | Pillar 2 gauge and Pillar 4 checklist ticks drawing themselves |
| **Lenis** | 1.3.32 | MIT | Smooth scrolling, wired into ScrollTrigger |
| Google Fonts | — | OFL | Bricolage Grotesque (headings), Plus Jakarta Sans (body) |

### Why not Three.js like the reference site?
The Ascencia reference uses Three.js r128 with pre-baked particle data. We get the same particle look
with a plain **Canvas 2D** renderer (`js/scene.js`). It samples particles straight from the SVG
illustrations in `#lib` in `index.html`, so:
- the landmarks, colours and roadblocks are edited as ordinary SVG, with no 3D pipeline;
- no extra ~600 KB library is needed, and it runs well on phones (the pixel ratio is capped, particle density is reduced on mobile, and rendering pauses off-screen).

## Files
- `index.html`: content, the SVG art library (`#lib`), and the roadblock source SVGs (`.src`)
- `css/style.css`: layout, brand tokens, night/day themes, mobile rules
- `js/scene.js`: the particle journey (scenery sampling, pedalling rider IK, morphs, scroll timeline)
- `js/sections.js`: animations below the journey (marquee, stacked pillars, RM0 counter, reveals)

## Options
- `?theme=day` gives a light background with ink-coloured particles (the default is the deep-blue night theme).
- `prefers-reduced-motion` switches to a static frame with all story cards listed.

## Run locally
```
python -m http.server 5173
```
Then open http://127.0.0.1:5173/. The page needs a server (not `file://`) so the SVG-to-canvas sampling works.
