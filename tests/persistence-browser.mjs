import assert from 'node:assert/strict';

export async function testPersistence({evaluate, until}) {
  const load = name => evaluate(`view.onLoadFile(new TFile(${JSON.stringify(name)}))`);
  const typeNote = text => evaluate(`view.noteInput.value=${JSON.stringify(text)};view.noteInput.dispatchEvent(new Event('input'))`);
  const retry = () => evaluate(`document.querySelector('.pdfaw-save-warning button').click();view.saveQueue`);
  const stored = 'JSON.parse(storage.get("Draft.pdf.obsidian-annot.json"))';
  await load('Draft.pdf');
  await evaluate(`window.realCreate=view.app.vault.create;window.realModify=view.app.vault.modify;
    view.app.vault.create=async()=>{throw new Error('Controlled create failure')}`);
  try {
    await typeNote('first draft');
    await evaluate(`(async()=>{
      const leaf = view.leaf;
      await view.onClose();
      view.cleanups.forEach(cleanup=>cleanup());
      window.view = plugin.viewFactory(leaf);
      await view.onOpen();
    })()`);
    assert.equal(await evaluate('storage.has("Draft.pdf.obsidian-annot.json")'), false);
    await load('Draft.pdf');
    assert.equal(await evaluate('view.noteInput.value'), 'first draft', 'A new tab recovers the draft after failed file creation');
    assert.ok(await evaluate('view.saveWarning.offsetHeight>0 && !view.retrySave.disabled'));
    assert.equal(await retry(), false, 'A second failure keeps the retry action available');
    await evaluate('view.app.vault.create=realCreate');
    assert.equal(await retry(), true);
    assert.equal(await evaluate(stored + '.notes'), 'first draft');
    assert.equal(await evaluate('view.saveWarning.hidden'), true);

    await evaluate(`view.app.vault.modify=async()=>{throw new Error('Controlled modify failure')}`);
    await typeNote('second draft');
    await load('Unrelated.pdf');
    assert.equal(await evaluate('view.noteInput.value'), '');
    assert.equal(await evaluate('view.saveWarning.hidden'), true);
    assert.equal(await evaluate(stored + '.notes'), 'first draft', 'Failed modification preserves the previous file');
    await load('Draft.pdf');
    assert.equal(await evaluate('view.noteInput.value'), 'second draft', 'Reopening recovers the failed edit for the correct PDF');
    await evaluate('view.app.vault.modify=realModify');
    await typeNote('updated before retry');
    assert.equal(await retry(), true);
    assert.equal(await evaluate(stored + '.notes'), 'updated before retry', 'Retry writes the latest edit');

    // Let a final input event arrive while the switch is waiting on the vault.
    await evaluate(`window.writeStarted=false;
      const gate=new Promise(resolve=>{window.finishWrite=resolve});
      view.app.vault.modify=async(...args)=>{window.writeStarted=true;await gate;return realModify(...args)}`);
    await typeNote('slow write');
    await evaluate(`window.switching=view.onLoadFile(new TFile('Unrelated.pdf'));void 0`);
    await until('writeStarted');
    assert.equal(await evaluate('view.noteInput.disabled'), true);
    await typeNote('slow write with final input');
    await evaluate('finishWrite();switching');
    assert.equal(await evaluate(stored + '.notes'), 'slow write with final input');
    assert.equal(await evaluate('view.notesTimer===undefined && !view.noteInput.disabled'), true);
    assert.equal(await evaluate('storage.has("Unrelated.pdf.obsidian-annot.json")'), false, 'The previous timer never creates a sidecar for another PDF');
  } finally {
    await evaluate('window.finishWrite?.();view.app.vault.create=realCreate;view.app.vault.modify=realModify');
  }
  await load('Draft.pdf');
  assert.equal(await evaluate('view.noteInput.value'), 'slow write with final input');
  assert.equal(await evaluate('view.saveWarning.hidden'), true);
  console.log('PASS: failed create/modify, document-specific recovery, retry and late input during a slow save');
}
