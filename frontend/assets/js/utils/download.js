// download.js: downloads a subject's MCQ Book PDF. The file comes from the backend (login required),
// never from a public URL, so the answers are only available to registered students.
import { h } from '../core/dom.js';
import { api } from '../core/api.js';
import { busy, toast } from '../components/ui.js';

function toBlob(base64, type) {
  const bin = atob(base64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type });
}

export function downloadStudyPdf(subjectId, button) {
  return busy(button, async () => {
    try {
      const file = await api('study.pdf', { subjectId });
      const href = URL.createObjectURL(toBlob(file.data, file.mime));
      const link = h('a', { href, download: file.name, hidden: true });
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(href), 60000);
      toast(`Downloaded ${file.name} (${(file.size / 1048576).toFixed(1)} MB)`, 'success');
    } catch (err) {
      toast(err.message, 'error', 6000);
    }
  });
}
