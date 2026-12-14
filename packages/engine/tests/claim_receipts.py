"""Made-up payment receipts as the OCR reader gives them: one string per text line, shaped like GPay, PhonePe, Paytm and
a bank's NEFT page (ADR 0232). No real person, account or transaction."""

UTR = "434812345678"

GPAY = [
    "₹2,001",
    "Completed",
    "14 Dec 2026, 4:05 pm",
    "To CREDUCATION TECHNOLOGIES PVT LTD",
    "From MADE UP PARENT (Made Up Bank)",
    "XXXXXXXX1234",
    "UPI transaction ID",
    UTR,
    "To: school@icici",
    "Google transaction ID",
    "CICAgKDmade12345upid",
]

PHONEPE = [
    "Transaction Successful",
    "04:05 pm on 14 Dec 2026",
    "Paid to",
    "CREDUCATION TECHNOLOGIES",
    "₹2,001",
    "Transfer Details",
    "Transaction ID",
    "T2612141605123456789012",
    "Debited from",
    "XXXXXX1234",
    "₹2,001",
    f"UTR: {UTR}",
]

PAYTM = [
    "Paid Successfully",
    "₹ 2,001",
    "To CREDUCATION TECHNOLOGIES PVT LTD",
    f"UPI Ref No: {UTR}",
    "Order ID: 998877665544",
    "14 Dec 2026, 04:05 PM",
    "From: 98XXXXXX10",
]

NEFT_UTR = "MADE426348123456"
NEFT = [
    "Transaction Successful",
    "Amount",
    "INR 2,001.00",
    "Transaction Date",
    "14-12-2026",
    "UTR Number",
    NEFT_UTR,
    "Beneficiary",
    "CREDUCATION TECHNOLOGIES PVT LTD",
]
