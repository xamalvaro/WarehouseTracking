# 2026-12-11: SU:2 retro applied

- Alvaro: "For SU:2; Do 1, 2, For FP:2 do recommended". Done: **coding standard 29** and its unit test (every `var(--name)` is set in `src/style.css`); it found a second missing colour at once: the offline pill's error state used `--bad`, which never existed (now `--brick` / `--brickT`). **Standard 24 widened**: Cancel or Esc of a mode that changes as it goes is checked after a change was made. **Mockup before a look change**: proposed as a change to the `strategic-ai-coding` skill (Alvaro saves it from the card). Dropped: SU:2b's two proposals, FP:2's other three.
- Evidence: unit 148/148; the new test shown failing with `--bad` put back.
