import { Notice, TFile, Vault } from "obsidian";
import { readSidecar, Sidecar } from "./model";

/** One store per plugin instance, so failed writes survive closing a PDF tab. */
export class AnnotationStore {
  private pending = new Map<string, Promise<boolean>>();
  private drafts = new Map<string, { json: string; notice: Notice }>();

  constructor(private vault: Vault) {}

  hasDraft(pdfPath: string) { return this.drafts.has(pdfPath); }

  async load(pdfPath: string): Promise<Sidecar> {
    await this.pending.get(pdfPath);
    const file = this.vault.getAbstractFileByPath(`${pdfPath}.obsidian-annot.json`);
    // Validate the existing file even when we have a draft to recover.
    const saved = file instanceof TFile ? readSidecar(await this.vault.read(file), pdfPath) : null;
    const draft = this.drafts.get(pdfPath);
    if (draft) return readSidecar(draft.json, pdfPath);
    return saved ?? { version: 2, pdfPath, annotations: [], notes: "" };
  }

  save(data: Sidecar): Promise<boolean> {
    const { pdfPath } = data;
    const path = `${pdfPath}.obsidian-annot.json`;
    const json = JSON.stringify(data, null, 2);
    const previous = this.pending.get(pdfPath);
    const write = async () => {
      await previous;
      try {
        const file = this.vault.getAbstractFileByPath(path);
        if (file instanceof TFile) await this.vault.modify(file, json);
        else await this.vault.create(path, json);
        this.drafts.get(pdfPath)?.notice.hide();
        this.drafts.delete(pdfPath);
        return true;
      } catch (error) {
        const notice = this.drafts.get(pdfPath)?.notice ?? new Notice(
          `Could not save changes to ${pdfPath}. Use Retry save in that PDF before closing Obsidian. Changes are only in memory.`, 0
        );
        this.drafts.set(pdfPath, { json, notice });
        console.error("Remark My Words: save", error);
        return false;
      }
    };
    const result = write().finally(() => {
      if (this.pending.get(pdfPath) === result) this.pending.delete(pdfPath);
    });
    this.pending.set(pdfPath, result);
    return result;
  }
}
