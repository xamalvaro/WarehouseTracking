# 2026-12-07: P3 follow-up: screen-reader message race on GitHub

- GitHub's browser job failed "…and a screen reader hears it": its faster machine confirmed the waiting change within a moment of coming back online, so "1 change sent." replaced "You're back online." before anyone (or the check) could hear it. Now, when changes are sent while "Back online" still shows, both are said together ("You're back online. 1 change sent.").
- Evidence: browser 101/101 here; couldn't make this machine fail it (too slow to hit the race); the GitHub run on this commit is the proof.
