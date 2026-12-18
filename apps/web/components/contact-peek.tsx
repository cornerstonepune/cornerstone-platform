"use client";

import { useRef, useState, type CSSProperties } from "react";
import { ICON_SIZE, Icon } from "@/lib/icons";

/** wa.me digits for an Indian mobile (91 + 10), or null: 10 digits, or 12 starting 91; spaces, + and - ignored. */
const wa = (phone: string) => {
  const d = phone.replace(/[\s+()-]/g, "");
  return /^[6-9]\d{9}$/.test(d) ? `91${d}` : /^91[6-9]\d{9}$/.test(d) ? d : null;
};

// A person's name in a list, with how to reach them one hover (or tap) away (Nimish 18 Dec: "the phone numbers can come as a hover
// over the parent's name"). The row stays one line a person; the card shows phone, WhatsApp and email, each a link. The card is fixed
// to the screen, so a table's scroll box never cuts it off; it stays open while the pointer or keyboard focus is inside it.
// The numbers stay in the page's text (hidden until asked for), so the page's own search and a screen reader still find them.
export function ContactPeek({ name, relation, phone, email }: { name: string; relation?: string | null; phone?: string | null; email?: string | null }) {
  const [at, setAt] = useState<CSSProperties | null>(null);
  const box = useRef<HTMLSpanElement>(null);
  const shut = useRef<ReturnType<typeof setTimeout> | null>(null);
  const open = () => {
    if (shut.current) clearTimeout(shut.current);
    const r = box.current?.getBoundingClientRect();
    if (!r) return;
    const wide = 288; // 18rem, the card's width
    const left = Math.max(8, Math.min(r.left, window.innerWidth - wide - 8));
    const below = r.bottom + 160 < window.innerHeight;
    setAt(below ? { left, top: r.bottom + 4 } : { left, bottom: window.innerHeight - r.top + 4 });
  };
  const close = (soon = true) => {
    if (shut.current) clearTimeout(shut.current);
    if (soon) shut.current = setTimeout(() => setAt(null), 150);
    else setAt(null);
  };
  const digits = phone ? wa(phone) : null;
  return (
    <span
      ref={box}
      className="b-contact"
      data-block="ContactPeek"
      onPointerEnter={(e) => e.pointerType === "mouse" && open()}
      onPointerLeave={(e) => e.pointerType === "mouse" && close()}
      onFocus={open}
      onBlur={(e) => !e.currentTarget.contains(e.relatedTarget as Node | null) && close(false)}
      onKeyDown={(e) => e.key === "Escape" && close(false)}
    >
      <button type="button" className="b-contact-name" aria-expanded={Boolean(at)} onClick={() => (at ? close(false) : open())}>
        {name}
        {relation ? <span className="b-contact-rel"> {relation}</span> : null}
      </button>
      <span className="b-contact-pop" role="group" aria-label={`How to reach ${name}`} style={at ?? undefined} data-open={at ? "" : undefined}>
        {phone ? (
          <a href={`tel:${phone.replace(/[^\d+]/g, "")}`} className="b-contact-line">
            <Icon name="parent" size={ICON_SIZE.table} />
            <span className="num">{phone}</span>
          </a>
        ) : (
          <span className="b-contact-line b-contact-none">No phone</span>
        )}
        {digits ? (
          <a href={`https://wa.me/${digits}`} target="_blank" rel="noreferrer" className="b-contact-line">
            <Icon name="whatsapp" size={ICON_SIZE.table} />
            WhatsApp
          </a>
        ) : null}
        {email ? (
          <a href={`mailto:${email}`} className="b-contact-line">
            <Icon name="email" size={ICON_SIZE.table} />
            <span className="b-contact-mail">{email}</span>
          </a>
        ) : (
          <span className="b-contact-line b-contact-none">No email</span>
        )}
      </span>
    </span>
  );
}
