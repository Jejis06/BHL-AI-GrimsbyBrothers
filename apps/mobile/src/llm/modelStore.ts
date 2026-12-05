import { Directory, File, Paths } from "expo-file-system";
import { DEFAULT_MODEL_ID, getModel, type ModelSpec } from "./models";

/** Modele trzymamy w katalogu dokumentów aplikacji: <Documents>/models/*.gguf */
function modelsDir(): Directory {
  const dir = new Directory(Paths.document, "models");
  if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
  return dir;
}

export function modelFile(spec: ModelSpec): File {
  return new File(modelsDir(), spec.fileName);
}

/** Ścieżka bez schematu file:// (tak oczekuje llama.rn). */
export function modelPath(spec: ModelSpec): string {
  return modelFile(spec).uri.replace(/^file:\/\//, "");
}

export function isDownloaded(spec: ModelSpec): boolean {
  const f = modelFile(spec);
  return f.exists && f.size === spec.sizeBytes;
}

export interface DownloadProgress {
  bytesWritten: number;
  totalBytes: number;
}

export async function downloadModel(
  spec: ModelSpec,
  onProgress: (p: DownloadProgress) => void,
  signal?: AbortSignal,
): Promise<void> {
  const target = modelFile(spec);
  if (target.exists) target.delete();
  await File.downloadFileAsync(spec.url, target, {
    idempotent: true,
    signal,
    onProgress: ({ bytesWritten, totalBytes }) =>
      onProgress({ bytesWritten, totalBytes: totalBytes > 0 ? totalBytes : spec.sizeBytes }),
  });
  if (!isDownloaded(spec)) {
    const size = modelFile(spec).size;
    throw new Error(`Pobrany plik ma zły rozmiar (${size} B, oczekiwano ${spec.sizeBytes} B)`);
  }
}

export function deleteModel(spec: ModelSpec): void {
  const f = modelFile(spec);
  if (f.exists) f.delete();
}

// --- wybrany model (mały plik tekstowy, bez dodatkowych zależności) ---

function selectionFile(): File {
  return new File(modelsDir(), "selected.txt");
}

export async function getSelectedModel(): Promise<ModelSpec> {
  const f = selectionFile();
  if (!f.exists) return getModel(DEFAULT_MODEL_ID);
  return getModel((await f.text()).trim());
}

export function setSelectedModel(spec: ModelSpec): void {
  const f = selectionFile();
  if (!f.exists) f.create();
  f.write(spec.id);
}
