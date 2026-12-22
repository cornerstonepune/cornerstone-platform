import { engineSendWithin } from "@/lib/engine";
import type { Heard } from "@/components/speak-words";

// Spoken words to text for a feedback box (ADR 0274): the recording goes to the engine's speech to text (the chat's, ADR 0261) and only
// the words come back. Nothing is stored. The caller checks who is asking and the right first.
const MOST = 3 * 1024 * 1024;

export async function hearRecording(f: FormData): Promise<Heard> {
  const file = f.get("file");
  if (!(file instanceof File) || !file.type.startsWith("audio/")) return { ok: false, words: "", said: "That was not a recording." };
  if (file.size > MOST) return { ok: false, words: "", said: "That was too long. Keep it under 30 seconds." };
  try {
    const audio = Buffer.from(await file.arrayBuffer()).toString("base64");
    const r = await engineSendWithin("/work/chat/hear", { audio_b64: audio, filename: file.name.slice(-80) || "voice.webm" }, 60_000);
    const got = (await r.json().catch(() => null)) as { heard?: string } | null;
    // the speech service failing (or not set up) is not silence: say which, so nobody repeats a recording that cannot work
    if (!r.ok) return { ok: false, words: "", said: "The words could not be heard just now. Type them instead." };
    const words = (got?.heard ?? "").trim();
    return words ? { ok: true, words } : { ok: false, words: "", said: "No words were heard. Type them instead." };
  } catch {
    return { ok: false, words: "", said: "The words could not be heard. Type them instead." };
  }
}
