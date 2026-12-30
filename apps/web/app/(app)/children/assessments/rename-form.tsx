import { renameThisAssessment } from "./[key]/actions";

/** Name an assessment: one field and a button, the educator's own words over the built name. `back` is the address to return to. */
export function RenameForm({ assessmentKey, name, back }: { assessmentKey: string; name: string; back: string }) {
  return (
    // the name is read where it stands (the page's title); the box opens when someone wants to change it (page check 93)
    <details className="mt-1">
      <summary className="cursor-pointer underline underline-offset-2">Rename</summary>
    <form action={renameThisAssessment} className="mt-1 flex flex-wrap gap-1" data-rename="">
      <input type="hidden" name="key" value={assessmentKey} />
      <input type="hidden" name="back" value={back} />
      <input name="name" defaultValue={name} maxLength={120} aria-label="Name this assessment" data-rename-name="" className="input min-w-0 flex-1 !py-1 !text-[length:var(--text-label)]" />
      <button type="submit" data-rename-save="" className="btn secondary !px-2 !py-1 !text-[length:var(--text-caption)]">
        Save the name
      </button>
    </form>
    </details>
  );
}
