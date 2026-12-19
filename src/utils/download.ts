export function downloadText(filename: string, text: string, mime = 'text/csv;charset=utf-8') {
  // Prepend BOM for CSV so Excel opens ₹ and other UTF-8 characters correctly
  const blob = new Blob([mime.startsWith('text/csv') ? '\uFEFF' + text : text], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
