# Agent instructions

## Desktop lyrics are frozen

Unless the user explicitly asks to change desktop lyrics in the current
request, **do not modify any desktop-lyrics behavior, interaction, hit region,
lock logic or visuals**. Do not "improve" it while working on other features.
If a change is unavoidable, explain why and get explicit approval first.

Current baseline (since commit `4d3e15d`):

- Locked state is fully click-through; no clipping shape (cleared once).
- Unlocked state is draggable only on a padded band around the lyric text and
  the hint pill (about 30px left/right, 24px top/bottom); the rest of the stage
  stays click-through. The middle-click lock/unlock hot area matches that band.
- The hint pill appears after about 1.5s of hover; the close button joins the
  hit area only while the pill is visible; drag positions are remembered.
- `npm run check:lyrics-hit` encodes these assertions.

Details: `docs/MAINTENANCE.md` (section "桌面歌词冻结约定").
