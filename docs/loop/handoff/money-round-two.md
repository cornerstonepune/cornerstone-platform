# Handoff: Money, second round (page check 22, 35 to 38, 126, 183, 186 to 189)

Branch `plan/money-round-two`, after Money (#1876) and the menu polish (#1879). Words, order and shared parts only. Nothing about rights, stored data or how a figure is worked out changed.

## Done
- 22, 188: on Fees the first family starts at 46% of a laptop screen (was 63%) and at 730 px on a phone (was about 1,000). By grade is a tab under Money in; one line of filters; the roll line is under the list. The Fee register shows eight rows of each list on a phone, then "Show all" (`PhoneList`).
- 183: "Fees" is the tab, the title and nothing else's name; Bank, Remind, Upload and Receipts use the shell's own path (Money › ...). `Crumbs` draws Back like `Trail` (`components/back.tsx`), so a head of the profit and loss and every curriculum page have it too.
- 35, 37, 189: no blank heading in a Money table: buttons moved to `DataTable`'s `actions`, the first column of the profit and loss is "What". The balance sheet's two dark buttons are quiet ones, and "Type its opening balances" no longer repeats the button beside it.
- 36: a person with no salary shows a dash beside "Add salary".
- 38, 186: Tally asks whose bank account takes the fees once, over the files. The empty box keeps its icon beside its words (`.b-empty`, every page).
- 126: under the class cards, Children says only who is in no class (joining, daycare only, no class yet), never the total again.
- 28: Claims to approve and Claims to pay carry their tab's name as their title, and no longer end in a lone "My claims" button.
- 182, the register's part: its lines fit a 1280 px window with the Move button whole.
- 187: one part draws every refused page (`Refused` in components/not-yours.tsx).

## Tests changed, and why
- `u293`: the office's Money in now has a second row (Fees, By grade); the check that the Fee register is a founder's stays (ADR 0322 point 8).
- `u286`: the Tally question is read from its own section over the files (ADR 0322 point 9).

- `u121-money-approve-pay`: the two claims pages' titles are their tabs' names (point 8).
- `u230`: Joining waits behind "More filters" (point 8).

## Next
181, 182 and 184 (the Fees window's instalments, Fees at 1300 px wide, dates) belong to the fix thread's shared table work.
