# Handoff: the look on families, fees, money, stock, setup and staff

- **School setup** is a set of doors (`components/doors.tsx`): a tile in the colour of its part of school life, its name, and where it stands now. It was a table with an explaining column.
- **The roll line** on Children, Families and Fees is figures with drawings; children with no class or no fee line are an amber chip (`roll-line.tsx`).
- **Families**: on a phone each child reads beside their class. **Fees**: nothing-due and no-receipt cells are empty, a zero tile is left out, Details and Remind sit side by side on a phone. **Staff**: faces, class chips, and one chip for whether the school can reach them.
- **What a page is for** waits behind its ⓘ. What a thing *is* (a lesson's objective, a worksheet's number, a paper's code) is a new `lead` line, always seen: the ⓘ had hidden those.
- A section's explaining line (`Section why="..."`) is behind an ⓘ too; pass a node when it holds a figure.
- Eyebrows that only repeat the menu's own word are gone.
- A page of one thing keeps its panel's heading for a screen reader, which takes the focus.
