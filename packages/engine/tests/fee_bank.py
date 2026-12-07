"""A made-up bank statement in ICICI's net-banking layout for the tally's tests (#1051, ADR 0144): title rows, the
headings, then one row per line. No real account, name or number."""

import csv
import io

HEAD = [
    "S No.",
    "Value Date",
    "Transaction Date",
    "Cheque Number",
    "Transaction Remarks",
    "Withdrawal Amount (INR )",
    "Deposit Amount (INR )",
    "Balance (INR )",
]


def statement(*rows: tuple) -> str:
    """Each row is (date text, deposit text, narration, reference) or, for a withdrawal, (date text, "", narration,
    reference, withdrawal text)."""
    out = io.StringIO()
    w = csv.writer(out)
    w.writerow(["Account Statement of a made-up school account", "", "", "", "", "", "", ""])
    w.writerow(["Period 01/06/2027 to 30/06/2027", "", "", "", "", "", "", ""])
    w.writerow([])
    w.writerow(HEAD)
    for n, (day, credit, narration, ref, *debit) in enumerate(rows, 1):
        w.writerow([n, day, day, ref, narration, debit[0] if debit else "", credit, "1,00,000.00"])
    return out.getvalue()
