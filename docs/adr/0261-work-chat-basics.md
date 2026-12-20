# 0261 — Work chat basics: reply, edit, delete, seen by, voice notes, search, mute

Date: 2026-12-19. Status: accepted (Nimish, 19 Dec 2026: "staff must prefer the console's staff chat over WhatsApp").
Goal: none — proved by packages/engine/tests/test_chat_basics.py and apps/web/tests/u261-chat-basics.spec.ts

## Why
ADR 0260 gave staff a chat, but it lacked what people use WhatsApp for. Until it has the basics, the work will keep being said where
nothing is kept. This adds them, phone first, with no new table.

## Decision
1. **Reply** (`chat_message.reply_to`). `chat_send` gains a last argument `p_reply_to` (default null, so the old five arguments work). The
   door refuses a message of another chat, a system line or a deleted one. The bubble quotes the author and the first line (140 letters);
   a tap goes to the original, loading older lines when it is not drawn.
2. **Edit** (`chat_edit`): the writer's own text, for 15 minutes by the database's clock, never a system line or a deleted one. The words
   before are appended to `chat_message.edits` ({body, at}); the line shows "edited". **Delete** (`chat_withdraw`): the writer at any time;
   in a room or Staff notices also someone with the right `events` or the room's admin. It sets `withdrawn_at` (and `withdrawn_by`), the
   words stay in the database, readers see "Message deleted", and a deleted message's files are no longer served (`chat_file`).
3. **Seen by** (`chat_seen`, and `seen_n`/`seen_of` in `chat_messages` for one's own lines): M is everyone who can read the thread but the
   writer, by the same facts `chat_people` uses (now one function, `internal.chat_reader_ids`: members of a direct chat or room, the class's
   grants today, the event's owner and task people, the task's owner and asker, everyone for Staff notices); N is those whose `read_upto`
   is at or after the message. Known limit: for a class chat or Staff notices M counts people the pilot switch (`work.on`) may not yet let in.
4. **Voice notes**: an audio file (webm, mp4, ogg or mp3) through the existing `chat_file` path, 4 MB, with `chat_file.secs` (1 to 300; the
   recorder stops at 4 minutes, at 24 kbit/s, about 720 KB). It plays inline (the file route answers byte ranges, which Safari needs).
   After Send the site reads the writer's own recording through `chat_voice`, asks the engine's `POST /work/chat/hear` (Sarvam, through
   `adapters/speech.py`; with no key it answers no words) and keeps the words once with `chat_heard` in `chat_message.heard`; search finds them.
5. **Search** (`chat_search`): body and heard words, every chat the person can read (the hits are found first, then each hit's thread is
   checked with `chat_open_to_me`; a room's lines from before the person joined are not found), 50 newest first, with the chat's name,
   author, time, a snippet and `behind` (how many lines are newer, so the page opens the chat far enough back). `%` and `_` are letters.
6. **Mute** (`chat_member.muted_until`; `chat_mute` with 8h, 1w, always or unmute; "always" is the year 9000). A muted chat shows a mark
   and a grey unread count. The engine's chat push (`work/nudges.plan_chat`, `runner.threads_of`) skips muted members, never a mention.
7. **The poll sees changes.** `chat_thread.touched_at` is set by an edit, a delete, heard words, and a read that takes in something
   new (so "Seen by" moves); `chat_since` and `chats_list.changed_at` answer the greater of `last_at` and `touched_at`. Reading nothing
   new touches nothing, so two open pages never keep each other busy. `last_at` still means "newest message".
8. **Menu**: ⋯ on every line (44 px), and a finger held on a line for half a second on a phone: Reply, Copy, Edit, Delete, Make it a
   task, Seen by. Edit is offered by the clock at the moment the menu opens; the database decides.

## Consequences
- No table. Columns: chat_message reply_to, edited_at, edits, heard, withdrawn_by; chat_member muted_until; chat_thread touched_at;
  chat_file secs. Doors added: chat_edit, chat_withdraw, chat_seen, chat_search, chat_mute, chat_voice, chat_heard (+ internal
  chat_reader_ids, chat_title): functions 329 to 338. `chats_list` and `chat_messages` return more columns (dropped and made again).
  `chat_file_add` gains `p_secs`, `chat_send` gains `p_reply_to` (the old signatures are replaced; callers with the old arguments work).
- A voice note is audio of staff talking: the recording goes to Sarvam like the educator notes do, so the school's "No retention" setting
  on the Sarvam workspace applies here too.
- Not built: forwarding, reactions, voice-note speed, editing who is mentioned in an edit (mentions stay as sent), notifications for edits.
