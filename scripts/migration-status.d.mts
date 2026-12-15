export interface MigrationFile { file: string; version: string; name: string }
export const BASELINE: string;
export function migrationFiles(dir?: string): MigrationFile[];
export function statusSql(files: MigrationFile[]): string;
