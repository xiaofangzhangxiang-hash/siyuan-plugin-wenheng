import { clone, emptyConfig, validateConfig } from './model.ts';
import type { Config } from './types.ts';
export interface StorageIO {
    read(): Promise<unknown | null>;
    write(value: Config): Promise<void>;
    lock?<T>(task: () => Promise<T>): Promise<T>;
}
export class ConfigStore {
    value = emptyConfig();
    error = '';
    private queue: Promise<unknown> = Promise.resolve();
    private disposed = false;
    constructor(private io: StorageIO) { }
    async load() { const task = async () => { if (this.disposed)
        return clone(this.value); try {
        const value = await this.io.read();
        if (!this.disposed) {
            this.value = value === null ? emptyConfig() : validateConfig(value);
            this.error = '';
        }
    }
    catch {
        if (!this.disposed)
            this.error = '版式配置未能读取，已保留原文件。请重试后再保存。';
    } return clone(this.value); }; const work = this.queue.catch(() => { }).then(task); this.queue = work; return work; }
    async change(mutate: (latest: Config) => Config): Promise<Config> {
        const task = async () => { if (this.disposed)
            throw Error('插件已停用'); const latest = await this.io.read(); const next = validateConfig(mutate(latest === null ? emptyConfig() : validateConfig(latest))); await this.io.write(next); const verify = await this.io.read(); if (JSON.stringify(validateConfig(verify)) !== JSON.stringify(next))
            throw Error('保存结果未确认，请重新读取后核对'); if (this.disposed)
            throw Error('插件已停用，保存结果请重新核对'); this.value = next; this.error = ''; return clone(next); };
        const work = this.queue.catch(() => { }).then(() => this.io.lock ? this.io.lock(task) : task());
        this.queue = work;
        try {
            return await work;
        }
        catch (e) {
            this.error = e instanceof Error ? e.message : '版式未能保存';
            throw e;
        }
    }
    dispose() { this.disposed = true; }
}
export async function timeout<T>(operation: Promise<T>, ms = 8000): Promise<T> { let timer: ReturnType<typeof setTimeout>; try {
    return await Promise.race([operation, new Promise<never>((_, reject) => { timer = setTimeout(() => reject(Error('保存或读取超时，请重新读取后核对')), ms); })]);
}
finally {
    clearTimeout(timer!);
} }
