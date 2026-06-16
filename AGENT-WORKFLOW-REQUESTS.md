# Terminal Bridge — requested changes to support multi-agent Claude Code

From the Anpi "lead" session. These make running several Claude Code agents (worktrees) + a lead session
safer and faster. Ordered by value. Keep the existing readability constraints (Cascadia Mono, large text,
spacing — don't shrink) and don't break mobile.

## P1 — prevent broken deploys
1. **Update the Anpi deploy command — new project name AND `--commit-dirty=true`.** The app was renamed to
   "Anpi Learning" and moved to a NEW Pages project: deploy target is now `anpi-learning`
   (https://anpi-learning.pages.dev), not `anpi`. Also, kana-flashcards is now a git repo, so without
   `--commit-dirty=true` wrangler PROMPTS about uncommitted changes and hangs the pty. New command:
   `npx wrangler pages deploy . --project-name=anpi-learning --commit-dirty=true`
   (Update the Deploy button command + the PRESETS/CLAUDE.md note. The old `anpi` project is retired.)
2. **Deploy only from `main`.** A Pages Direct Upload pushes the *active tab's whole folder*, so deploying
   from a `wt/*` worktree publishes that branch's half-finished state. Make the 🚀 Deploy button **refuse (or
   loudly confirm) when the active tab is a worktree** — allow deploy only from the project's main tab. This
   structurally enforces "one deploy, from main, after Gather."

## P2 — spawn briefed agents instantly
3. **Auto-inject a startup prompt when opening a worktree tab.** Today ⑂ Parallel opens a blank shell that
   still needs Claude launched + a long charter pasted (painful on mobile). Let a tab carry an optional
   "startup prompt" that's sent automatically after Claude starts — ideally selectable per lane. Source it
   from the repo's `.agents/PROMPTS.md` (the lead maintains paste-ready briefs there), or a small dropdown of
   saved prompts. This turns "spawn agent on lane X" into one tap.
4. **Long-prompt paste helper for mobile.** A way to pick a saved/long prompt and `typeAndEnter` it, so the
   lead can dispatch a full charter from the phone without fighting the keyboard.

## P3 — supervise the fleet at a glance
5. **Multi-agent status overview.** You already classify each session active/choice/idle (the tab dot +
   vibrate). Add a compact roll-up (a strip or panel listing every tab + its state + last line) so the lead
   can see which agent is waiting on a `choice` prompt without cycling tabs. Tapping it jumps to that tab.
6. **Gather feedback.** After ⇊ Gather, show which `wt/*` branches merged (and which were skipped for
   uncommitted/conflict), then surface a one-tap "Deploy (main)" only on success.

## Nice-to-have
7. **Mark a "lead" tab.** Let one tab be flagged as the lead/main (on `main`); only it shows Deploy. Visual
   cue so it's obvious which tab integrates.
8. Per-preset default branch/worktree color already exists — consider auto-naming worktrees `wt/<lane>`
   (game/lessons/badges/security) to match the Anpi charters.

## Context
The Anpi repo now has `CLAUDE.md` (full project guide) and a `.agents/` control center (`PROMPTS.md`,
`ROADMAP.md`, `WAVELOG.md`). Agents read CLAUDE.md + their lane prompt; the lead session reviews, Gathers,
and deploys. NOTE: worktrees fork from **committed** state — CLAUDE.md/.agents must be committed to `main`
before new worktree tabs can see them.
