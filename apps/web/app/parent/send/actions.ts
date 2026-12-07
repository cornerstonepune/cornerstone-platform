"use server";

/** Files the form for the signed-in parent through `pii.file_parent_request(<parent id>, child, kind, words, from, to, 'page')`,
 *  or redirects back with the refusal's words; success → `/parent?sent=1`. */
export async function sendRequest(form: FormData): Promise<void> {
  void form;
  throw new Error("not implemented");
}
