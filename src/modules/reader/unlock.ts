/**
 * Unlock PDF: remove a PDF's password or restrictions — only with the password that allows it.
 *
 * - Open password (needed to read the file): typing it to open the file is the authorization;
 *   unlocking removes the need for it.
 * - Restrictions (no printing, no changes…) are set with a separate permissions ("owner")
 *   password. They are removed only when that password is given. Passwords are never guessed.
 *
 * The unlocked file replaces the open document in memory. Nothing is written until the user
 * saves: Save asks before replacing the protected original; Save a Copy leaves it untouched.
 */
import { showDialog, toast, errorMessage } from '../../state/ui';
import { useWorkspace } from '../../state/workspace';
import { decryptAsync, protectionAsync } from './annotClient';
import { initAnnots } from './annotActions';
import { loadPdf } from './pdf';
import { clearPageUndo } from './pageActions';
import { getReaderDoc, replaceContent } from './session';
import type { Protection } from './qpdf';

async function askOwnerPassword(restrictions: string[], wrong: boolean): Promise<string | null> {
  const list = restrictions.length ? restrictions.join(', ') : 'some actions';
  const r = await showDialog({
    title: 'Permissions password needed',
    message: wrong
      ? 'That is not the permissions password. Check it and try again.'
      : `The author of this PDF restricted ${list}. To remove the restrictions, enter the permissions password (also called the owner password). If you don't have it, ask the person who made the PDF.`,
    input: { value: '', label: 'Permissions password', password: true },
    buttons: [
      { label: 'Cancel', value: 'cancel' },
      { label: 'Unlock', value: 'ok', primary: true },
    ],
  });
  return r.button === 'ok' ? (r.input ?? '') : null;
}

/** Remove the protection of the open PDF, after checking the user is allowed to. */
export async function unlockPdf(docId: string): Promise<boolean> {
  const d = getReaderDoc(docId);
  if (!d) return false;
  if (!d.protection?.encrypted) {
    toast('info', 'This PDF is not protected', 'It has no password or restrictions to remove.');
    return false;
  }
  let info: Protection;
  let password = d.password ?? '';
  try {
    toast('info', 'Checking the PDF…');
    info = await protectionAsync(d.bytes, password);
  } catch (e) {
    toast('error', "Couldn't read the PDF's protection", errorMessage(e));
    return false;
  }
  if (!info.encrypted) {
    toast('info', 'This PDF is not protected', 'It has no password or restrictions to remove.');
    return false;
  }
  if (info.restrictions.length && !info.owner) {
    // Restrictions: only the permissions password may remove them.
    for (let wrong = false; ; wrong = true) {
      const pw = await askOwnerPassword(info.restrictions, wrong);
      if (pw === null) return false;
      try {
        const check = await protectionAsync(d.bytes, pw);
        if (check.passwordOk && check.owner) {
          password = pw;
          break;
        }
      } catch (e) {
        toast('error', "Couldn't check the password", errorMessage(e));
        return false;
      }
    }
  } else {
    const r = await showDialog({
      title: 'Unlock PDF',
      message: info.restrictions.length
        ? `Remove the password and the restrictions (${info.restrictions.join(', ')}) from this PDF? Anyone with the file will be able to open and change it.`
        : 'Remove the password from this PDF? Anyone with the file will be able to open it.',
      buttons: [
        { label: 'Cancel', value: 'cancel' },
        { label: 'Unlock', value: 'ok', primary: true },
      ],
    });
    if (r.button !== 'ok') return false;
  }
  try {
    const plain = await decryptAsync(d.bytes, password);
    const pdf = await loadPdf(plain, async () => null);
    if (!getReaderDoc(docId)) {
      void pdf.loadingTask.destroy();
      return false;
    }
    await replaceContent(d, pdf, plain);
    d.password = undefined;
    d.unlocked = true;
    clearPageUndo(docId);
    await initAnnots(docId);
    useWorkspace.getState().markEdited(docId);
    toast('success', 'PDF unlocked', 'Use Save a Copy to keep the protected original, or Save to replace it.');
    return true;
  } catch (e) {
    toast('error', "Couldn't unlock the PDF", errorMessage(e));
    return false;
  }
}
