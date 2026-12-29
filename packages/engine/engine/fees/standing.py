"""What counts in the bank tally, as SQL: which payments a bank line may still take, and what a line has already (ADR 0144, 0312)."""

# A payment a bank line may still be matched to: not a reversal, not reversed, in no match, and not a part of another (ADR 0296).
STANDING = (
    "p.reverses is null and p.part_of is null and not exists (select 1 from fee_payment r where r.reverses = p.id)"
    " and not exists (select 1 from fee_bank_match m where m.payment_id = p.id)"
)
# A line with no match: the person has not decided it.
UNDECIDED = "not exists (select 1 from fee_bank_match m2 where m2.line_id = o.id)"
# What a line's standing payments add up to (ADR 0312); null when it has none. A match whose payment was reversed no longer counts.
FOUND = (
    "(select sum(fee_transfer_amount(f.payment_id)) from fee_bank_match f where f.line_id = l.id and f.payment_id is not null"
    " and not exists (select 1 from fee_payment r where r.reverses = f.payment_id))"
)
# Lines whose proposed payment no longer stands (reversed, or matched to another line).
DEAD = (
    "o.proposed_payment_id is not null and " + UNDECIDED + " and not exists"
    " (select 1 from fee_payment p where p.id = o.proposed_payment_id and " + STANDING + ")"
)
