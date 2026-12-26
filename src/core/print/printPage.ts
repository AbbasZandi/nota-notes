export function triggerAppPrint(jobName?: string): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event('nota:prepare-print'));
  }

  const runPrint = () => {
    const win = window as unknown as {
      NotaAndroidPrint?: { printPage: (name?: string) => void };
    };
    if (win.NotaAndroidPrint?.printPage) {
      win.NotaAndroidPrint.printPage(jobName || 'Nota-Document');
      return;
    }
    window.print();
  };

  if (typeof requestAnimationFrame === 'function') {
    requestAnimationFrame(() => requestAnimationFrame(runPrint));
  } else {
    setTimeout(runPrint, 40);
  }
}
