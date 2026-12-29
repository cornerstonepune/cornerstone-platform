# Glossary

_Domain terms, one line each. Agents use these words exactly in code, tickets and UI. Maintained by `domain-modeling` during Plan._

| Term | Means | Not to be confused with |
|---|---|---|
| educator | a member of staff who teaches a class | "teacher" (never in anything a parent sees) |
| coordinator | staff who approve skills, timetables and reports, and see all classes | |
| staff | anyone on `pii.staff`; they sign in to the school's pages | a parent (signs in only to their own parent's page) |
| family | the household a child belongs to: every child joined by a shared parent's mobile number; brothers and sisters are the children of one family | a class |
| parent | an adult of a family (father, mother or guardian) the school contacts; their name and contacts are personal data | staff, educator |
| programme | what a child is in for a school year: a grade at a campus, with or without daycare | a class (a grade's section) |
| programme word | one word of the children file's "Programs" text: a grade at a campus, or daycare | |
| next year's programme | the next grade up at the same campus (or the one campus that has it), proposed by the rule and corrected by the office | |
| assessment report | after an assessment's papers are signed off: the class report (question by question, children x questions, by skill, who needs it again) and each child's report (every question with what they wrote and the mark); never a rank (ADR 0181) | the parent report (Reports: a child's term report, line by line, two approvals) |
| part of a paper | the questions of one question type on a paper (`item.template` → `question_type.words`); a child has it as got it / getting there / not yet, by the `report.*_share` thresholds (ADR 0182) | a skill (a paper tests one skill set) |
| assessment note | the note for a parent on one child's assessment page: written by a model from the code's facts, held to them, edited or rewritten on request by an educator, approved one by one or all at once for a class (ADR 0182) | the parent report (all of a child's answers) |
| exceptions list | the children the rule cannot place (daycare only, an unknown programme, a name that matches two children, not in the file), for the office to deal with; never guessed | |
| office | the staff who see Setup's names (coordinators, heads, ops); they keep the family record | educator |
| legal entity | a company or trust the school runs through (`pii.legal_entity`); it signs the contract, is named on the bill or owns the bank account (ADR 0281) | a campus; a business |
| business | one of the five heads of the school's profit and loss: school, daycare, clubs, transport, shared (`pii.finance_business`); each belongs to one legal entity (ADR 0281) | a legal entity |
| split (of a payment) | what a payment paid for, charge by charge, kept when it is recorded (`pii.finance_split`); money no charge takes yet waits (ADR 0282) | the due steps (what a family owes) |
| bill (of a vendor) | what the school owes a vendor or landlord, borne by one business and legal entity (`pii.finance_bill`, ADR 0285) | the claim (a member of staff's own spending) |
| earned (income) | the part of a fee that belongs to a month: a year's tuition evenly over the school year's months, whatever day an instalment falls due (ADR 0285) | received (money in) |
| payslip | one person's pay for one month: salary, extra, what is kept back and the claims paid with it (`pii.payslip`, ADR 0286) | the salary (what is agreed a month, `pii.salary`) |
| kept back | what the law takes from pay before it reaches the bank: PF, ESI, PT, LWF, TDS (ADR 0286) | the school's share (its own cost on top) |
| school fees, transport, daycare, clubs | the four things a family is charged for, each its own account (`fee_service`, ADR 0296). A payment and its receipt are for one of three: school fees, transport, or daycare and clubs (`fee_payment.covers`) | "fees" for all of them together |
| tax invoice | what a registered entity gives for one taxable fee, with the GST inside it, numbered and never changed (`pii.finance_invoice`, ADR 0287) | the receipt (money received) |
| credit note | the paper that undoes one tax invoice, whole, with its why (ADR 0287) | a reversal (of the fee itself) |
| Tally file | one legal entity's month as balanced debits and credits in Tally's Excel layout; a draft until a founder closes the month, then kept as it is (`pii.finance_file`, ADR 0288) | the bank statement tally (matching payments) |
| finance switch | PF, ESI, professional tax, labour welfare fund, TDS or GST, on or off for one legal entity from a month; set by a founder, never changed once written (ADR 0281) | a config setting |
| fee plan | one school year's fees as the fee sheets give them: fee bands, heads, the three payments and their dates, one-time fees, benefits and their cap; seeded rows | a payment plan of one family |
| agreed fee | a child's fee for a year as the school agreed it at admission, with its own instalments; replaces the plan's instalments and sibling line for that child; the parent sees school's fee, concession and agreed fee, never the reason (ADR 0228) | a correction of one line (ADR 0185) |
| new joiner | a child whose programme for a school year is their first at the school (`year_programme.intake = new`), as an admitted child is placed; Fees › Joining lists their families (ADR 0230) | a child continuing from last year |
| fee band | an annual fee shared by grades (Playgroup; Nursery; Junior KG & Senior KG; Grade 1; Grade 2, 3 & 4; Grade 5 pays Grade 4's) | band (a grade band G1–G4) |
| seat confirmation / seat booking advance | the first, fixed payment of the year's annual fee: "seat confirmation" for a child who continues, "seat booking advance" for a new joiner | a one-time fee |
| one-time fee | the registration and admission fees, charged once to a new joiner | the seat booking advance (part of the annual fee) |
| place | something a child holds that the family is charged for: a class (school), a month of daycare (a booking) or a club; every place charges the one family account (ADR 0157) | a seat (the seat confirmation payment) |
| club | an after-school activity a child joins month to month (Chess, Taekwondo...); `club` in the database (ADR 0157) | an activity (the curriculum's learning activity) |
| hours a day | a daycare booking's week of hours divided by 5; the month's fee is hours a day x the rate for the child's age (ADR 0159) | hours in the month (not used: holidays do not change the fee) |
| booking window | the days a parent may book or change next month's daycare: from the 1st to the 25th of the month before (a setting); after it only the office changes a booking | the due date (also the 25th) |
| mid-month start | a daycare booking that starts after the 1st: half the month's fee with 15 days or fewer left (the start date counted), the full fee with more (ADR 0159 item 10) | pro-rating (not used: never by days or hours) |
| payment claim | a parent's word, with a screenshot and reference, that they paid the school; it never moves a balance until the office accepts it and records the payment | a payment (`fee_payment`, recorded by the office) |
| part-year fee | the annual fee of a child who joins part-way: only the months left, the joining month included | |
| sibling benefit | 5% off the younger child's annual fee; every child of a family but the eldest | |
| pay-in-full benefit | 5% off the annual fee when the whole year is paid by the 1st instalment's date | |
| benefit cap | the most a child's sibling and pay-in-full benefits together take off in a year | |
| charge | one line a family owes for a child: an instalment, a one-time fee, a late fee, a benefit (a minus), or a reversal | a payment |
| payment | money the office records against a family: transfer, cheque or cash, with its reference | a charge |
| reversal | a new line that is the exact opposite of a wrong charge or payment; money is never edited | a correction by editing |
| balance | what a family owes: its charges minus its payments | |
| bank line | one money-in line of a bank statement the office uploads | a payment |
| parent's page | what a signed-in parent sees: their family's children, the fees owed, paid and the balance, and what they sent with its answer; one family only | the office's pages |
| sign-in link | a one-time link sent to a parent in WhatsApp, tied to their number; it opens their parent's page (ADR 0147). An emailed link comes later, only for parents who need it | a password |
| request | what a parent sends from their page: an absence, a concern or a grievance; it is kept in the platform and posted into the parent's chat on the desk | a claim |
| absence | a request saying a child will be away, with the first and last day and a reason | |
| concern | a request raising something the parent wants the school to look at | a grievance |
| grievance | a formal complaint; seen, like every ticket, by the educators of the child's class, the coordinator and the principal (ADR 0147 items 5, 17) | a concern |
| desk reader | a role that sees every class's chats on the desk, grievances included: rows of `desk_reader`, seeded coordinator and head (ADR 0147 item 17) | an agent |
| answer | the school's reply to a ticket, given in the parent's chat on the desk | |
| ticket level | 1 Low to 4 Urgent: how long a parent's message may wait for a reply, on which clock, who owns it and who is told when it is late; rows of `ticket_level` the school edits (ADR 0233) | priority |
| reply due | when a ticket's reply is due: its level's minutes on the school clock (school hours on school days) or on the always clock; worked out by the engine's clock, never typed (ADR 0233) | SLA, deadline |
| escalation step | one numbered reminder of a late ticket, emailed to the level's roles and recorded once (`ticket_event`, kind escalated) (ADR 0233) | alert |
| desk | the school's WhatsApp number and its inbox, run in Chatwoot (ADR 0147) | the platform |
| ticket | one parent's conversation on the desk, labelled with the child's class and topic, assigned to a person | a request |
| tally | matching each bank line to a recorded payment, or setting it aside with a note; what is left on either side is for a person | |
| campus | Gurukul (Nursery–G5) or Neev (PG–K1); Nursery and K1 run at both | |
| acting as | a coordinator viewing as another role; changes the view, never the permission | a permission grant |
| skill | one thing a child can do, with its registry id as issued (`NUM.OPS.01`) | learning objective |
| skill set | a skill described at its four levels | |
| difficulty | Easy, Medium, Hard, Advance | L−/L0/L+, Level A/B |
| rung | internal ladder step R1–R14, X1, X2 | never shown on an educator's screen |
| band | grade band G1–G4 | |
| case / taxonomy case | the kind of question a template asks, derived by code | anything typed by a person |
| learning objective | the curriculum's atom; links activities to skills | skill |
| profile group | one of the 24 groups of the capability profile (`CS-PROFILE`, e.g. "Number and measure"), under 8 capabilities; each carries the words capable / kind / unafraid | capability (the 8 parents) |
| skill group | the one profile group a registry skill is evidence of, as Nimish approved it (`skill_profile_group`, ADR 0115) | an objective's own group |
| on default | a G1–G4 objective whose profile group is still its subject default because no skill of it has an approved skill group (origin `default` in `objective_profile_group`) | a group a person chose |
| profile approver | the role (`profile_approver`) that decides skill groups; granted to Nimish alone | coordinator (cannot decide this kind) |
| activity | a lesson activity under an objective (strand / head) | |
| blueprint | the slots a paper asks for | sheet template |
| item / question | one question in the bank | |
| template | the unit of trust a question is generated from | |
| misconception | a known wrong method (`M_…` procedural, `M0nn` external) | |
| predictor | code that computes the wrong answer a misconception gives | |
| verifier | code that checks what a model wrote | a person's approval |
| exchange / regroup | carrying in column arithmetic | "borrow" (never) |
| three signals | blank, wrong, wrong-with-working; always kept distinct | |
| week declaration | the educator's statement of what was taught this week | |
| prescription | which skill and level a child gets next, and why | |
| sheet template | a paper's design | sheet instance; a subject sheet (part of a prompt) |
| sheet instance | one printed copy for one child, with QR `CS` + 6 hex | sheet template; a subject sheet (part of a prompt) |
| spare | an extra unassigned copy in a pack | |
| pack | a class's printed papers, in order, with a key | |
| home paper | a paper sent home after the class picture | |
| custom paper | a paper made for one child by hand | |
| capture / scan | a photographed page | |
| Upload papers | the page where any scans go in at once, each page placed on its child's paper by the code printed on it (ADR 0184) | an assessment's Upload tab (the same drop zone, inside one assessment) |
| Needs you (pages) | the pages of uploaded files on which no code could be read: each waits until a person gives it a code or sets it aside | answers to check |
| set aside (a page) | a person said a page is not a paper page (blank, a back side, a cover): it no longer waits and is never read | a paper left out of a reading (ADR 0168) |
| reader | PaddleOCR digit reading | vision models (rejected, ADR 0019) |
| confirm queue / answers to check | read answers a person must settle | |
| sign off | an educator's approval that a paper's results stand | |
| left out of the marks | a question an educator has taken out of an assessment's marks, for every child's paper of it (signed off or not, and any read later), with who, when and why; its answers stay, but no mark, paper count, skill count or skill evidence counts them; "Put back" undoes it (ADR 0168) | a blank (the child wrote nothing; it still counts) · a removed question (taken off a paper before print) |
| item result | what a child answered on one question | evidence event |
| evidence event | one append-only signal about a child on a skill; a correction is a new row | item result |
| child skill state | not_enough_yet, patterned, emerging, practising, secure, stretch_ready; written or observed | |
| status colour | green, amber, red, grey; a child is never shown red | |
| class picture / class card | every child on one skill or all skills, built on request | |
| parent report / parent note | words for parents; two approvals per line, needs consent | |
| approval | an append-only sign-off row; there is no approve-all | |
| curriculum proposal | a machine-made curriculum change waiting for a person | |
| prompt | a versioned row; a new version needs `engine eval` scored before it's active | a string in code (a defect) |
| eval case | a scored example a prompt version is tested on | |
| core (prompt) | the locked part of an AI step's prompt, in git and changed only by ADR: the skill's frame and SKILL.md, or a prompt file, with one `{{sheet}}` slot the subject sheet fills (ADR 0195, #1394) | a prompt row (core plus sheet, as the run reads it) |
| subject sheet | the per-subject part of an AI step's prompt: that subject's words, rules and examples for one purpose, held as versioned rows (`prompt_sheet`, one active per subject and purpose; a version's words are never rewritten); core plus sheet is the prompt. Maths' first sheets are its words from before the split, byte for byte | a printed sheet (sheet template, sheet instance) |
| flow_run | one logged run of a flow, with its cost | |
| machine-made vs person | the `source` of a row; machine data never overwrites a person's edit | |
| fortnight / week A, B | the two-week timetable pattern | |
| period / session / lesson | a timetable slot / a taught lesson | |
| voice note / educator note | a K2 educator's spoken note; children said as numbers | |
| note claim | a mark drawn from a voice note, confirmed by its educator | |
| materials line | a material an activity needs on a day | catalogue item |
| catalogue item | one entry in the single materials list | |
| stock move | an append-only change in stock on hand | |
| buy list | what to buy, from stock and materials lines | |
| claim | a staff expense filed with its bill, approved then paid (`expense`) | |
| unit | ordered objectives of one subject and grade under one big idea, with the task that ends it; a project lives here (`curriculum_unit`, ADR 0195) | `learning_objective.unit`, the source's own heading as printed |
| lesson | one lesson of a unit, always Engage → Understand → Connect, with its outcome, prior knowledge, keywords, misconception and response, materials and minutes (`lesson`, ADR 0195) | an activity (loose, under an objective, no arc) |
| Engage / Understand / Connect | a lesson's three parts in fixed order: Engage opens with a game, activity, story or real task (3–5 minutes, never the book); Understand builds the idea; Connect practises and links to the book | |
| kind of question | the questions of one skill set and one template; they lead to one objective (`question_objective`) | a part of a paper (what a paper shows) |
| signer | the one member of staff named per subject who approves the unit map (G1) and countersigns lessons (G2); `config` `curriculum.signer.<SUBJECT>` | Nimish |
| gate G1 / G2 | the chain's two human stops: G1 the signer approves a unit map; G2 an educator signs a lesson, then the signer countersigns | gate 0 (ADR 0125's database guards) |
| gate 1 | the Studio's name for gate G1: where a curriculum started in the Studio stops after steps 3 to 5 (objectives written, linked, ordered into units) for the signer to approve the unit map | G2 (a lesson's signatures) |
| pre-educator | a lesson the subject's signer alone made live while config `curriculum.lesson.single_signer_until_educators` is on, before educators sign on the portal (ADR 0200); it goes back to its educator for G2 once the setting is off (`lesson.pre_educator`) | a lesson an educator signed |
| version (of a lesson) | what the signer read: "v" and a count (one more for each fix in the Studio) for people, and the lesson's fingerprint, which changes with any change by anyone; a signature names both and is refused if either moved, and is kept with them (`change_log`, op `sign` / `countersign`) | a prompt version (what made it) |
| countersign | the subject's signer's second signature on a lesson an educator signed (G2), by someone other than that educator; it makes the lesson live | sign-all (there is none) |
| maker / checker | the step that made a row and the separate step or person that checked it; never the same | |
| Curriculum Studio | Curriculum › Studio: where a subject's curriculum is built, one build a row, and where people fix what each step made (ADR 0211) | the curriculum map (the finished curriculum) |
| build | one subject + grade + source (a framework, objectives or a textbook) taken through the chain; points at the existing tables, copies nothing (`curriculum_build`) | a run (one step worked once) |
| step | one link of the chain, a `curriculum_step` row in ADR 0195 order; done by code, a model (AI), a person ("you") or a gate | a stage of a campaign (money) |
| run | one step of one build worked once from the Studio, in the background: running, paused, stalled (no sign of life past `curriculum.studio.stale_minutes`), done or stopped with why (`flow_run`, flow `curriculum.studio`) | a build |
| fix / fix log | a person's change to what a step made (an answer, a mapping or a prompt): the real row changes and one row joins the fix log, who, when, before, after and the version that made the original; never changed or deleted (`curriculum_fix`, a ledger) | `change_log` (any edit to any row) |
| AI kept as is | an AI step's share of its machine-made rows no person fixed (a removed row still counts as made), also by the prompt version that made them; code and a person's steps show counts, never this | the checker's pass rate |
| refused row | an objective whose lesson the second checker refused, with its reason; Rewrite makes that one lesson again at its own price | a fix (a person's change) |
| old name | what educators taught an objective by before it existed: the skill sets whose kinds of question lead to it, or that sit over the registry skills it links to; "—" where none | the objective's own wording |
| joining form | what a family fills after their child is admitted (ADR 0234): care details, emergency contacts, home and an optional "about your child", signed by the parent; it lands on the child's Care tab (`pii.joining_form`) | the admission form (before the interview, in the admissions portal) |
| Care tab | a child's tab with what the joining form said: allergies first, emergency contacts, then each part; each look is logged | the child's notes |
| document | a file the school keeps for its staff in Setup › Documents (ADR 0235): a fee structure, a policy, a form; with a title, category, academic year, its versions and who opens it (all staff unless it names roles) | a parent's or a child's file (a claim screenshot, a scan) |
| version (of a document) | one file of a document, never changed; a new file is the next version and the older ones stay | a curriculum version |
| observation | a short note an adult writes about what they saw a child do, tagged to one area (and theme) and coloured green (strength), amber (watching) or red (needed an adult that day); never changed, only replaced or withdrawn (ADR 0240) | an activity observation (a kindergarten activity's level per child), a parent note |
| pattern | three or more observations of a child with the same area, theme and colour, on two or more days within six weeks; red never makes one (ADR 0240) | a single note |
| message (to parents) | words the school sends families by Home page, email and WhatsApp from Parents › Messages, written once and never changed; tested by its writer, approved by an Owner (ADR 0243) | a notice (Home page only), a ticket (a parent's chat) |
| playbook | how the school does a recurring job (Learning Showcase, Sports Day): its steps, each with a role, how many days before, the instructions, do's and don'ts, and the library documents it uses; kept by one person, read by all staff (ADR 0260) | a document (a single file), a lesson plan |
| event (school event) | a day the school runs with an owner and a date, made from a playbook, last year's event, files or nothing; its work is tasks (ADR 0260) | a calendar entry, a school day |
| task | one piece of staff work with an owner, who asked for it, a due date, a state (to do, doing, waiting, done) and the instructions it was given; Done asks for every must-send document to be ticked (ADR 0260) | a ticket (a parent's conversation), a daily repeat (there are none) |
| On me | the first tab of My day: every open task a person owns, late and urgent first (ADR 0260) | |
| staff chat | messages between staff: direct, a room, a class, an event, a task, or Staff notices; read only by who may (ADR 0260) | a ticket chat with a parent |
| report (from staff) | a bug, a change or a feature request a member of staff sends from Report a problem; it has a ticket number and a state: received, taken up, done, not now (ADR 0290) | a ticket (a parent's conversation) |
| figure | a number more than one page shows, with one meaning and one home where it is worked out; the map is `docs/figures.md` (ADR 0330) | a count a filter has narrowed |
| marked day | a school day on which a child has a mark: here, away or on leave (`child_day`); attendance is days here out of marked days (ADR 0330) | an unmarked day, which is never an absence |
| taught objective | an objective of a subject that is not retired and not an event or a project (`taught_objective`, ADR 0330) | every row of the objectives list |
