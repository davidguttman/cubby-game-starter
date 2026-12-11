# Design brief

Code does not start until every line below is filled.

1. **Pitch card.** The named game this starts from, three things kept, what is cut. Your user's pick, quoted.
2. **Mocks and art target.** Paths to the approved mocks. The art target, named as a console or a shipped game.
3. **Camera and sizes.** Camera; canvas 360x240 (3:2) and its safe middle (x 20..340); what fills the sides; the player's size against one large object.
4. **Controls.** A table beside the named game's. D-pad, A, B and Start only.
5. **Storyboard.** One full turn, and the first three minutes.
6. **Rules.** Short "always true" lines, and a data block.
7. **Skill ladder.** One row per level: buttons, tap or hold, timing.
8. **Hints.** Each hint, what it shows, when it retires.
9. **Content rule.** The rule for this game's content, with one bad example.
10. **Platform facts.** From the kit, not retyped: 3:2, made for the new Buddy's 720x480 screen (`kit/canvas.js`); the safe middle is the centred 4:3 part (`frame.safe`): everything a kid needs stays inside it, the sides are real art, and the old Buddy shows the full height and crops the sides to it; buttons as in `kit/input.js`; one save per player (`kit/save.js`); passwords (`kit/passwords.js`).
11. **Calls made.** Every call made without a pick, dated.
12. **Name.** The working name, marked as working; the store id `lantern-path`.
