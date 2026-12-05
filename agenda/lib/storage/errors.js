export class StorageError extends Error { constructor(m) { super(m); this.name = 'StorageError'; } }
export class ConflictError extends Error { constructor() { super('Archivio modificato da un’altra operazione'); this.name = 'ConflictError'; } }
