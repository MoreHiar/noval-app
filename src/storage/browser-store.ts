let opening: Promise<IDBDatabase> | undefined;

function database(): Promise<IDBDatabase> {
  opening ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('noval-web', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('records');
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error('浏览器存储升级被旧页面占用，请关闭旧页面后重试。'));
    request.onsuccess = () => {
      request.result.onversionchange = () => { request.result.close(); opening = undefined; };
      resolve(request.result);
    };
  }).catch(error => { opening = undefined; throw error; });
  return opening;
}

export async function browserRead<T>(key: string): Promise<T | undefined> {
  const db = await database();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction('records', 'readonly');
    const request = transaction.objectStore('records').get(key);
    transaction.oncomplete = () => resolve(request.result as T | undefined);
    transaction.onerror = transaction.onabort = () => reject(transaction.error ?? request.error);
  });
}

// Read and replace in one transaction: concurrent tabs never partially commit a record.
export async function browserUpdate<T>(key: string, update: (value: T | undefined) => T, changes?: (value: T) => { entries?: [string, unknown][]; remove?: string[] }): Promise<T> {
  const db = await database();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction('records', 'readwrite');
    const store = transaction.objectStore('records');
    const request = store.get(key);
    let result: T;
    let failure: unknown;
    request.onsuccess = () => {
      try {
        result = update(request.result as T | undefined);
        store.put(result, key);
        const batch = changes?.(result);
        for (const [name, value] of batch?.entries ?? []) store.put(value, name);
        for (const name of batch?.remove ?? []) store.delete(name);
      }
      catch (error) { failure = error; transaction.abort(); }
    };
    transaction.oncomplete = () => resolve(result);
    transaction.onerror = transaction.onabort = () => reject(failure ?? transaction.error ?? request.error);
  });
}

export async function browserBatch(entries: [string, unknown][], remove: string[] = []): Promise<void> {
  const db = await database();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction('records', 'readwrite');
    const store = transaction.objectStore('records');
    for (const [key, value] of entries) store.put(value, key);
    for (const key of remove) store.delete(key);
    transaction.oncomplete = () => resolve();
    transaction.onerror = transaction.onabort = () => reject(transaction.error);
  });
}
