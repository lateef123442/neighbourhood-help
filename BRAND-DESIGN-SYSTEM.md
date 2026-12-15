
# Neighbourhood Help — Brand & Mobile Design System

**Direction:** Confident local utility. Calm, dependable, clear and welcoming.

The app should feel like a well-run neighbourhood service: trustworthy enough for payments and home access, warm enough for everyday help, and simple enough to use one-handed on a phone.

## Brand principles

1. **Trust before decoration.** Use clear status, transparent prices, visible identity and predictable actions. Do not use bright color as a substitute for meaningful information.
2. **Local warmth, not a marketplace template.** Evergreen anchors the brand; a small citrus accent gives it energy without making every surface loud.
3. **Clarity wins.** Make the next useful action obvious. Keep service cards, request stages and messages easy to scan.
4. **Accessible by default.** Keep strong text contrast, generous touch targets, readable body copy and status labels that do not depend on color alone.

## Color system

| Token | Hex | Purpose |
|---|---|---|
| Primary / Evergreen | #0B5B45 | Main actions, selected states, brand mark |
| Deep evergreen | #083F30 | Hero surfaces and high-emphasis brand moments |
| Soft evergreen | #E5F2EA | Selected cards, safe information panels, icon wells |
| Citrus accent | #D9F36B | One-off highlight, celebratory moments and small accents |
| Accent ink | #17352A | Text on citrus |
| Background | #F5F8F5 | Main app canvas |
| Surface | #FFFFFF | Cards, sheets and controls |
| Muted surface | #EEF3EF | Secondary containers and input backgrounds |
| Main text | #14231C | Headlines and body copy |
| Secondary text | #52635A | Supporting copy |
| Muted text | #5E6F66 | Metadata; do not use for long body copy |
| Divider | #DDE6E0 | Quiet separation |
| Warning | #94570E on #FFF3DB | Pending / caution states |
| Information | #285F82 on #E8F2F8 | Informational states |
| Error | #B83E37 on #FCEBE9 | Errors and destructive actions |
| Rose semantic | #9F4655 on #F9E9EC | Review / attention states where needed |

**Usage rules**
- Evergreen is the only dominant brand color. Use it for primary CTAs, selected navigation and key status markers.
- Keep most screens on the light canvas with white surfaces. Empty space is intentional.
- Citrus is a highlight, not a second primary. Use dark evergreen text on it.
- Amber, blue and red are reserved for warning, information and error states.
- Never use a color by itself to communicate state; pair it with a label, icon or shape.
- Avoid gradients, colored card stacks and heavy shadows unless a specific moment needs extra emphasis.

## Typography

**Primary typeface: DM Sans.** Use one family throughout the interface to keep the visual language coherent and reduce font switching.

| Role | Size | Weight | Use |
|---|---:|---:|---|
| Screen headline | 28 | 800 | One main heading per screen |
| Home headline | 25 | 800 | Main home greeting |
| Section heading | 16 | 700 | Groups and card sections |
| Card title | 15 | 700 | Service, helper and request names |
| Body | 13–14 | 400–500 | Instructions, descriptions and messages |
| Supporting | 12–13 | 400–500 | Secondary information and short metadata |
| Label | 10–11 | 600–700 | Compact uppercase labels, never paragraph copy |
| Numeric emphasis | 22–25 | 700–800 | Price, total or key count |

Use regular, medium, semibold, bold and extra-bold only. Avoid thin weights. Keep body line height around 1.45–1.55 and headlines around 1.2–1.3. Let text wrap instead of squeezing it into narrow columns.

## Layout, shape and depth

- **Spacing scale:** 4, 8, 12, 16, 20, 24, 32.
- **Screen gutters:** 20 dp on standard phone screens.
- **Small controls:** 12–14 dp radius.
- **Buttons and inputs:** 14–16 dp radius; 48 dp minimum target, with primary actions around 54 dp high.
- **Cards:** 18–20 dp radius.
- **Hero surfaces:** 24 dp radius.
- **Chips and status pills:** full pill only where the shape communicates a compact tag.
- Use thin, quiet borders and one subtle shadow level for floating navigation or high-priority surfaces. Do not add shadows to every card.

## Components

- **Primary button:** evergreen fill, white bold label, one clear verb; use only for the most important action on the screen.
- **Secondary button:** white fill, quiet outline, evergreen icon/label.
- **Destructive button:** pale red fill and red label; use only for irreversible or destructive actions.
- **Inputs:** white surface, visible outline, evergreen focus state, persistent label and a clear error message.
- **Service icons:** consistent outline icon set, evergreen foreground and soft-evergreen icon well.
- **Navigation:** quiet white bottom bar, evergreen active state, readable label; do not turn every tab into a large pill.
- **Cards:** consistent padding, aligned title/metadata, one primary action at most.
- **Maps and tracking:** keep real location, status and update time explicit. Never show invented ETA, distance, ratings or proof photos.

## Motion and feedback

Use brief, purposeful transitions (roughly 160–220 ms), gentle pressed states and light haptics for important actions. Motion must not delay core tasks. Respect the existing reduced-motion preference.

## Accessibility and QA

- Target WCAG 2.2 AA contrast: at least **4.5:1** for normal text and **3:1** for large text.
- Preserve React Native font scaling. Recheck long labels, forms, cards and bottom navigation with larger system text.
- Maintain touch targets of at least 48 dp.
- Test the most important flows on a real Android phone: sign in, request service, compare offers, message helper, follow location, confirm completion, payment, report a problem and contact support.
- Check both short and long service names, long Nigerian addresses, large numbers and narrow screens.
- Keep the design light-first for this release. Add a true dark theme only when all component and semantic color roles have been designed and tested together.

## Why these choices

The evergreen-and-neutral scheme creates a consistent, low-noise base with a clear hierarchy for primary actions. DM Sans is a screen-oriented sans serif that remains usable at smaller UI sizes. The system follows established guidance on semantic color roles, type hierarchy, shape and accessibility rather than relying on decoration.

References:
- [Material Design 3 — Color, type, shape and tokens](https://developer.android.com/codelabs/m3-design-theming)
- [Android — Accessibility foundations](https://developer.android.com/design/ui/mobile/guides/foundations/accessibility)
- [Apple — Typography guidance](https://developer.apple.com/design/human-interface-guidelines/typography)
- [W3C — WCAG 2.2 contrast minimum](https://www.w3.org/TR/WCAG22/#contrast-minimum)
- [Google Fonts — DM Sans design description](https://github.com/google/fonts/blob/main/ofl/dmsans/DESCRIPTION.en_us.html)
- [Expo — Google Fonts in Expo apps](https://github.com/expo/google-fonts)
