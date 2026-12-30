# 0332 · The engine may send a parent message as its own role

30 December 2026. Status: accepted (Nimish, 30 Dec 2026: "on all points, do whatever is required; you have my go ahead").
Goal: none — proved by packages/engine/tests/test_messages_as_the_engine.py.

## Why

The engine has a database role of its own, `app_engine` (ADR 0046). As that role no parent message could go (ADR 0243), for two reasons:

- It asks how many WhatsApp chats may still start today (`internal.whatsapp_left`). That function was closed to everyone and given to no one.
- It marks each message sent. The right to do so was given and then taken back in the same migration: the convention that protects append-only
  ledgers takes any table with a statement trigger on `internal.forbid_change` for one, and the message tables used that trigger against
  TRUNCATE alone.

Live sends only because the engine there still connects as the owner. The day it moves to its own role, sending would have stopped. No test saw it,
because every test of a send ran as the owner.

## Decided

1. `app_engine` gets the way into the schema `internal` and the one function, which returns a number and changes nothing.
2. The message tables are kept from being emptied by a function of their own, `internal.forbid_truncate`, so they are no longer taken for ledgers.
3. `app_engine` may update only the columns a send writes. Never the words, the audience or who approved.
4. A send is tested as the engine's own role, and a test holds the list of what it may run in `internal`.

## What it costs

`app_engine` can now see that the schema's other functions exist. It still cannot run them.

## Not decided here

Moving live's engine to its own role. That needs its password set, which is Nimish's to do.
