import { sql } from "./db";

// goals/ck1-the-picture-is-the-question.yaml. Nimish, 2026-10-22: the picture shown for question 8 was question 11's.
// A box is shown as the part of the page an answer was read from only when the engine cut it from that question's own
// printed boxes (`boxes`, stored beside it by `boxes.read_page`) and no other question of the same page has the same
// one. Any other box — a region found by words, one given to several questions — is not that question's own, and the
// answer is shown whole instead. A function, so nothing touches the database until a query asks (the build has none).
// Reads `r` (item_result) and `i` (item), as every query of an answer does.
export const ownBox = () => sql`
  case when coalesce((r.raw_read::jsonb ->> 'boxes')::int, 0) > 0
        and jsonb_typeof(r.raw_read::jsonb -> 'box') = 'array'
        and not exists (
          select 1 from item_result o join item oi on oi.id = o.item_id
           where o.capture_id = r.capture_id and o.id <> r.id and oi.item_key <> i.item_key
             and o.raw_read::jsonb -> 'box' = r.raw_read::jsonb -> 'box'
             and coalesce(o.raw_read::jsonb ->> 'file_page', o.raw_read::jsonb ->> 'page')
                 is not distinct from coalesce(r.raw_read::jsonb ->> 'file_page', r.raw_read::jsonb ->> 'page'))
       then array(select jsonb_array_elements_text(r.raw_read::jsonb -> 'box'))::numeric[] end`;

// A number with a right answer for code to compare with: not a tick, not a sentence. Only an answer that is not this is a person's to
// mark Right or Wrong (ADR 0137 as amended: a person says what was written, code gives the result). Reads `r` and `i`.
export const keyedSql = () => sql`
  (coalesce(i.spec ->> 'kind', 'bare') <> 'text'
   and coalesce(i.spec ->> 'answer', result_response(i.responses, r.rid) ->> 'answer') is not null
   and coalesce(r.raw_read::jsonb ->> 'answer_state', '') <> 'for_a_person')`;

// The newest thing a person has said of what is written, and who: the newest `read_correction`, a judgement too, which carries what the
// box showed when it was pressed. A judgement of a tick or a sentence made before judgements carried that (its word is the reader's own
// reading, `model_read`) says nothing of what is written, and is passed over; of a number such a judgement stands, as the reading it was
// made of. One fragment, so a page and the save that checks it against what is stored (`shownOf`) never disagree. Reads `r` and `i`.
export const lastWord = () => sql`
  (select rc.human_read, rc.by from read_correction rc
    where rc.item_result_id = r.id and (rc.judged is null or rc.human_read is distinct from rc.model_read or ${keyedSql()})
    order by rc.created_at desc limit 1)`;
