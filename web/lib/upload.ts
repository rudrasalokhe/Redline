export function uploadFile(url: string, file: File, headers: Record<string, string>, onProgress: (value: number) => void, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    const cleanup = () => signal.removeEventListener('abort', abort);
    const abort = () => xhr.abort();
    xhr.open('PUT', url);
    xhr.timeout = 120_000;
    for (const [name, value] of Object.entries(headers)) xhr.setRequestHeader(name, value);
    xhr.upload.onprogress = event => { if (event.lengthComputable) onProgress(Math.round(event.loaded / event.total * 100)); };
    xhr.onload = () => { cleanup(); xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(new Error('Upload failed. Please try again.')); };
    xhr.onerror = () => { cleanup(); reject(new Error('Upload could not connect to storage. Check your connection and try again.')); };
    xhr.ontimeout = () => { cleanup(); reject(new Error('Upload timed out. Please try again.')); };
    xhr.onabort = () => { cleanup(); reject(new Error('Upload cancelled.')); };
    signal.addEventListener('abort', abort, { once: true });
    if (signal.aborted) { cleanup(); reject(new Error('Upload cancelled.')); return; }
    xhr.send(file);
  });
}
