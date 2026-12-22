export function triggerAppPrint(jobName?: string): void {
  const win = window as unknown as {
    NotaAndroidPrint?: { printPage: (name?: string) => void };
  };
  if (win.NotaAndroidPrint?.printPage) {
    win.NotaAndroidPrint.printPage(jobName || 'Nota-Document');
    return;
  }
  window.print();
}
