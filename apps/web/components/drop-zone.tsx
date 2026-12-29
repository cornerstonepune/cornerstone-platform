"use client";

import { useState } from "react";
import { Card } from "@/components/cards";
import { ICON_SIZE, Icon } from "@/lib/icons";

/** Choose scans or drop them; or a Drive link. Accepts the stated kinds; a wrong kind shows a message, a right one shows
 *  its name before anything is sent. */
export function DropZone({ accept = ["application/pdf", "image/"], kinds = "a PDF or a picture" }: { accept?: string[]; kinds?: string }) {
  const [names, setNames] = useState<string[]>([]);
  const [wrong, setWrong] = useState<string | null>(null);
  const take = (files: FileList | null) => {
    const all = [...(files ?? [])];
    const bad = all.find((f) => !accept.some((a) => f.type.startsWith(a)));
    setWrong(bad ? `${bad.name} is not ${kinds}.` : null);
    setNames(bad ? [] : all.map((f) => f.name));
  };
  return (
    <Card as="label" tone="dashed" data-block="DropZone" className="b-drop">
      <Icon name="upload" size={ICON_SIZE.heading} />
      <span>Choose scans or drop them here, or paste a Drive link</span>
      <input type="file" accept={accept.map((a) => (a.endsWith("/") ? `${a}*` : a)).join(",")} multiple onChange={(e) => take(e.target.files)} />
      {names.length ? <span data-files>{names.join(", ")}</span> : null}
      {wrong ? <span role="alert" data-error>{wrong}</span> : null}
    </Card>
  );
}

/** One file for a form (a CSV of payments, a bank statement, a stock count): a wide dashed zone to drop it on or click, the chosen
 *  file's name in it, and the form's own button inside the same zone, so the action sits where the file is (Nimish 18 Dec: "Check the
 *  file" floated half a page away from the file it checks). `label` names the input (tests and screen readers find it by it). */
export function FileDrop({ name, label, accept = ".csv,text/csv", hint, id, chosen, onFile, children }: { name: string; label: string; accept?: string; hint?: string; id?: string; chosen?: string | null; onFile?: (file: File) => void; children?: React.ReactNode }) {
  const [file, setFile] = useState<string | null>(null);
  const [over, setOver] = useState(false);
  return (
    <div
      className="b-filedrop"
      data-block="FileDrop"
      data-over={over ? "" : undefined}
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        const input = e.currentTarget.querySelector<HTMLInputElement>("input[type=file]");
        if (input && e.dataTransfer.files.length) {
          input.files = e.dataTransfer.files;
          setFile(e.dataTransfer.files[0].name);
          onFile?.(e.dataTransfer.files[0]);
        }
      }}
    >
      <label className="b-filedrop-pick">
        <Icon name="upload" size={ICON_SIZE.heading} />
        <span className="b-filedrop-words">
          <strong>{label}</strong>
          <span>{(chosen === undefined ? file : chosen) ?? "Drop it here, or click to choose"}</span>
          {hint ? <span className="b-filedrop-hint">{hint}</span> : null}
        </span>
        <input
          id={id}
          type="file"
          name={name}
          accept={accept}
          onChange={(e) => {
            const picked = e.target.files?.[0];
            setFile(picked?.name ?? null);
            if (picked) onFile?.(picked);
          }}
        />
      </label>
      {children ? <span className="b-filedrop-act">{children}</span> : null}
    </div>
  );
}
