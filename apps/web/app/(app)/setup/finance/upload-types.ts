import type { Read } from "./sheet";

/** One row of an uploaded sheet, judged: what it will be saved as (`shows`, one text a column), the word a founder must say the meaning of, or why it cannot be saved. */
export type Judged = { row: number; shows: string[]; amount: number; ask?: string; why?: string };
export type UploadState = { id: string; notice?: string; read?: Read[]; rows?: Judged[]; picked?: Record<string, string>; said?: Record<string, string>; saved?: { rows: number; amount: number } } | null;
export type UploadAction = (prev: UploadState, form: FormData) => Promise<UploadState>;
export type Option = { id: string; name: string };
/** What the file does not say and the founder does, once for the whole file. */
export type Say = { name: string; label: string; none?: string; options: Option[] };
